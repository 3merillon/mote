/**
 * WHY: deterministic CPU splat rasteriser matching mote's nearest-wins depth rule (`meet_splat`, `1 / t`,
 * `axis_of(F)`), extended with a separate second nearest-wins water layer, linear-light Beer-Lambert
 * absorption, Fresnel sky reflection, guarded screen-space refraction with foreground rejection, air haze
 * separated strictly to the air segment, and an NxN same-time supersampled truth renderer.
 */
import type { Vec3, View } from './math.ts';
import {
    axisOf, clamp, dot3, focalOf, litPlain, meetSplat, norm3, reflect3,
    skySeen, smoothstep, SUNLIGHT, toneChannel,
} from './math.ts';
import type { DrawnFrame } from './temporal.ts';

export const TAG_SKY = 0;
export const TAG_PICKET = 1;
export const TAG_MOVING = 2;
export const TAG_OCCLUDER = 3;
export const TAG_BED = 4;
export const TAG_RULER = 5;
export const TAG_SUBMERGED_STONE = 6;
export const TAG_FOREGROUND_ROCK = 7;
export const TAG_BANK = 8;
export const TAG_WATER = 9;

export interface SplatPrimitive {
    readonly pos: Vec3;
    /** Exact previous-frame world position of this same material point (`delta_p = pos - prevPos`). */
    readonly prevPos: Vec3;
    /** Shading normal. */
    readonly normal: Vec3;
    /** Optional geometric disc normal (defaults to `normal`; flat normal-only water keeps `[0, 1, 0]`). */
    readonly geomNormal?: Vec3;
    readonly bend: number;
    readonly radius: number;
    readonly colour: Vec3;
    readonly roughness: number;
    readonly tag: number;
}

export interface WaterSettings {
    /** Linear-light extinction per metre (R, G, B). Typical clear shallow water absorbs red fastest. */
    readonly extinction: Vec3;
    /** Linear-light in-scattered water body radiance at infinite depth (0 for pure absorption). */
    readonly scatter: Vec3;
    /** Air haze extinction coefficient per metre (0 disables air haze). */
    readonly airHaze: number;
    readonly airColour: Vec3;
    /** Screen-space refraction scale in pixels per unit normal bend per metre of depth. */
    readonly refraction: number;
    /** Reject refracted samples whose opaque depth is in front of the water surface. */
    readonly rejectForeground: boolean;
    /** Diagnostic check mode: water over a missing opaque pixel exposes magenta instead of hiding a hole. */
    readonly exposeGaps: boolean;
    /** Negative control: wrongly apply full-depth air haze to the opaque layer before water composition. */
    readonly wrongPreHaze: boolean;
    /** Which motion vector water pixels write into `DrawnFrame.motion`: `'surface'` or `'bed'`. */
    readonly waterMotion: 'surface' | 'bed';
    /** Specular roughness floor on water splats (unresolved wave slopes add on top of this). */
    readonly baseRoughness: number;
}

export const DEFAULT_WATER: Readonly<WaterSettings> = {
    extinction: [0.62, 0.22, 0.14],
    scatter: [0.008, 0.024, 0.036],
    airHaze: 0.012,
    airColour: [0.16, 0.21, 0.29],
    refraction: 14,
    rejectForeground: true,
    exposeGaps: true,
    wrongPreHaze: false,
    waterMotion: 'surface',
    baseRoughness: 0.04,
};

export interface RasterResult {
    readonly frame: DrawnFrame;
    /** Winning opaque splat tag per drawn pixel (TAG_SKY if none). */
    readonly opaqueTag: Uint8Array;
    /** True where a valid water splat stands strictly in front of the opaque layer. */
    readonly waterMask: Uint8Array;
    /** Linear-light opaque colour BEFORE air haze and BEFORE water composition (for analytic checks). */
    readonly opaqueLinear: Float32Array;
    /** Ray depth `t` (along `ahead`) for opaque layer (`Infinity` for sky). */
    readonly opaqueZ: Float32Array;
    /** Ray depth `t` (along `ahead`) for water layer (`Infinity` if none). */
    readonly waterZ: Float32Array;
    /** Ray length multiplier `length(ray)` at each pixel so path length = `(t_bed - t_water) * rayLen`. */
    readonly rayLen: Float32Array;
    /** Count of pixels where refraction rejected a foreground sample. */
    readonly foregroundRejected: number;
    /** Count of pixels where an unguarded refraction sample pulled a foreground pixel into water. */
    readonly foregroundLeaked: number;
    /** Count of pixels where water sat over a missing opaque pixel (terrain gap). */
    readonly waterOverGap: number;
}

function rasterLayer(
    splats: readonly SplatPrimitive[],
    view: View,
    width: number,
    height: number,
    shift: readonly [number, number],
    near: number,
): { nearness: Float32Array; winner: Int32Array } {
    const n = width * height;
    const nearness = new Float32Array(n);
    const winner = new Int32Array(n);
    winner.fill(-1);

    const focal = focalOf(height, view.fov);
    const [ax, ay] = axisOf(width, height, shift);
    const ex = view.eye[0], ey = view.eye[1], ez = view.eye[2];
    const rx = view.right[0], ry = view.right[1], rz = view.right[2];
    const ux = view.up[0], uy = view.up[1], uz = view.up[2];
    const fx = view.ahead[0], fy = view.ahead[1], fz = view.ahead[2];

    for (let id = 0; id < splats.length; id++) {
        const s = splats[id]!;
        const relX = s.pos[0] - ex;
        const relY = s.pos[1] - ey;
        const relZ = s.pos[2] - ez;
        const z = relX * fx + relY * fy + relZ * fz;
        if (z < near) continue;

        const scale = focal / z;
        const px = ax + (relX * rx + relY * ry + relZ * rz) * scale;
        const py = ay - (relX * ux + relY * uy + relZ * uz) * scale;
        const radPx = s.radius * scale;

        if (radPx < 0.7072) {
            const hx = Math.floor(px);
            const hy = Math.floor(py);
            if (hx >= 0 && hx < width && hy >= 0 && hy < height) {
                const slot = hy * width + hx;
                // Match WebGPU 32-bit float nearness so Float64 rounding never breaks coplanar ties.
                const invZ = Math.fround(1 / z);
                if (invZ > nearness[slot]! || (invZ === nearness[slot]! && id > winner[slot]!)) {
                    nearness[slot] = invZ;
                    winner[slot] = id;
                }
            }
            continue;
        }

        const gn = s.geomNormal ?? s.normal;
        const nx = gn[0], ny = gn[1], nz = gn[2];
        const relLen = Math.hypot(relX, relY, relZ);
        if (nx * relX + ny * relY + nz * relZ >= Math.min(s.bend * s.radius, 1) * relLen) continue;

        const x0 = Math.max(0, Math.ceil(px - radPx - 0.5));
        const x1 = Math.min(width - 1, Math.floor(px + radPx - 0.5));
        const y0 = Math.max(0, Math.ceil(py - radPx - 0.5));
        const y1 = Math.min(height - 1, Math.floor(py + radPx - 0.5));

        for (let y = y0; y <= y1; y++) {
            const dy = (ay - y - 0.5) / focal;
            for (let x = x0; x <= x1; x++) {
                const dx = (x + 0.5 - ax) / focal;
                const rayX = fx + rx * dx + ux * dy;
                const rayY = fy + ry * dx + uy * dy;
                const rayZ = fz + rz * dx + uz * dy;
                const t = meetSplat(relX, relY, relZ, nx, ny, nz, s.bend, s.radius, rayX, rayY, rayZ);
                if (t <= near) continue;
                const slot = y * width + x;
                const invT = Math.fround(1 / t);
                if (invT > nearness[slot]! || (invT === nearness[slot]! && id > winner[slot]!)) {
                    nearness[slot] = invT;
                    winner[slot] = id;
                }
            }
        }
    }

    return { nearness, winner };
}

function applyAirHaze(
    r: number, g: number, b: number,
    distMetres: number,
    sigma: number,
    airColour: Vec3,
): [number, number, number] {
    if (sigma <= 0 || !Number.isFinite(distMetres)) return [r, g, b];
    const t = Math.exp(-sigma * distMetres);
    return [
        r * t + airColour[0] * (1 - t),
        g * t + airColour[1] * (1 - t),
        b * t + airColour[2] * (1 - t),
    ];
}

function waterSpecularGlint(n: Vec3, viewDir: Vec3, sunDir: Vec3, rough: number): Vec3 {
    const r = Math.max(rough, 0.03);
    const v: Vec3 = [-viewDir[0], -viewDir[1], -viewDir[2]];
    const h = norm3([sunDir[0] + v[0], sunDir[1] + v[1], sunDir[2] + v[2]]);
    const nl = Math.max(dot3(n, sunDir), 0);
    const nv = Math.max(dot3(n, v), 1e-3);
    const nh = Math.max(dot3(n, h), 0);
    const a2 = r * r * r * r;
    const denom = nh * nh * (a2 - 1) + 1;
    const k = (r + 1) * (r + 1) / 8;
    const shape = a2 / (3.14159 * denom * denom) / (4 * (nl * (1 - k) + k) * (nv * (1 - k) + k));
    const vh = clamp(dot3(v, h), 0, 1);
    const edge = 0.02 + 0.98 * Math.pow(clamp(1 - vh, 0, 1), 5);
    const spec = Math.min(shape * edge, 40) * nl;
    return [SUNLIGHT[0] * spec, SUNLIGHT[1] * spec, SUNLIGHT[2] * spec];
}

export interface RenderOptions {
    readonly width: number;
    readonly height: number;
    readonly view: View;
    readonly shift: readonly [number, number];
    readonly sun: Vec3;
    readonly deep?: number;
    readonly near?: number;
    readonly exposure?: number;
    readonly water?: WaterSettings;
}

/**
 * Renders opaque splats and optional water splats into a mote-compatible `DrawnFrame` plus inspection buffers.
 */
export function renderSplats(
    opaque: readonly SplatPrimitive[],
    waterSplats: readonly SplatPrimitive[],
    opts: RenderOptions,
): RasterResult {
    const { width, height, view, shift, sun } = opts;
    const deep = opts.deep ?? 1;
    const near = opts.near ?? 0.02;
    const exposure = opts.exposure ?? 1;
    const wCfg = opts.water;
    const n = width * height;

    const op = rasterLayer(opaque, view, width, height, shift, near);
    const wt = waterSplats.length > 0 ? rasterLayer(waterSplats, view, width, height, shift, near) : null;

    const focal = focalOf(height, view.fov);
    const [ax, ay] = axisOf(width, height, shift);
    const picture = new Float32Array(n * 4);
    const motion = new Float32Array(n * 3);
    const reactive = new Float32Array(n);
    const opaqueTag = new Uint8Array(n);
    const waterMask = new Uint8Array(n);
    const opaqueLinear = new Float32Array(n * 3);
    const opaqueZ = new Float32Array(n);
    const waterZ = new Float32Array(n);
    const rayLenArr = new Float32Array(n);
    const viewDirX = new Float32Array(n);
    const viewDirY = new Float32Array(n);
    const viewDirZ = new Float32Array(n);

    // Pass 1: shade opaque layer (before air haze, so water composition never double-hazes).
    for (let y = 0; y < height; y++) {
        const dy = (ay - y - 0.5) / focal;
        for (let x = 0; x < width; x++) {
            const slot = y * width + x;
            const dx = (x + 0.5 - ax) / focal;
            const rayX = view.ahead[0] + view.right[0] * dx + view.up[0] * dy;
            const rayY = view.ahead[1] + view.right[1] * dx + view.up[1] * dy;
            const rayZ = view.ahead[2] + view.right[2] * dx + view.up[2] * dy;
            const rLen = Math.hypot(rayX, rayY, rayZ) || 1;
            const vDir: Vec3 = [rayX / rLen, rayY / rLen, rayZ / rLen];
            rayLenArr[slot] = rLen;
            viewDirX[slot] = vDir[0];
            viewDirY[slot] = vDir[1];
            viewDirZ[slot] = vDir[2];

            const id = op.winner[slot]!;
            const invZ = op.nearness[slot]!;
            if (id < 0 || invZ <= 0) {
                const sky = skySeen(vDir, sun, 1);
                opaqueLinear[slot * 3] = sky[0];
                opaqueLinear[slot * 3 + 1] = sky[1];
                opaqueLinear[slot * 3 + 2] = sky[2];
                opaqueZ[slot] = Infinity;
                opaqueTag[slot] = TAG_SKY;
            } else {
                const s = opaque[id]!;
                const c = litPlain(s.colour, s.normal, s.roughness, vDir, sun);
                opaqueLinear[slot * 3] = c[0];
                opaqueLinear[slot * 3 + 1] = c[1];
                opaqueLinear[slot * 3 + 2] = c[2];
                opaqueZ[slot] = 1 / invZ;
                opaqueTag[slot] = s.tag;
                motion[slot * 3] = s.pos[0] - s.prevPos[0];
                motion[slot * 3 + 1] = s.pos[1] - s.prevPos[1];
                motion[slot * 3 + 2] = s.pos[2] - s.prevPos[2];
            }

            if (wt && wt.winner[slot]! >= 0 && wt.nearness[slot]! > 0) {
                waterZ[slot] = 1 / wt.nearness[slot]!;
            } else {
                waterZ[slot] = Infinity;
            }
        }
    }

    // Pass 2: composite water (when strictly in front of opaque layer) and apply air haze to the air segment.
    let foregroundRejected = 0;
    let foregroundLeaked = 0;
    let waterOverGap = 0;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const slot = y * width + x;
            const tOp = opaqueZ[slot]!;
            const tWt = waterZ[slot]!;
            const rLen = rayLenArr[slot]!;
            const vDir: Vec3 = [viewDirX[slot]!, viewDirY[slot]!, viewDirZ[slot]!];

            const hasWater = wt !== null && wCfg !== undefined && tWt < tOp && Number.isFinite(tWt);
            if (!hasWater) {
                let r = opaqueLinear[slot * 3]!;
                let g = opaqueLinear[slot * 3 + 1]!;
                let b = opaqueLinear[slot * 3 + 2]!;
                if (wCfg && wCfg.airHaze > 0 && Number.isFinite(tOp)) {
                    [r, g, b] = applyAirHaze(r, g, b, tOp * rLen, wCfg.airHaze, wCfg.airColour);
                }
                picture[slot * 4] = r;
                picture[slot * 4 + 1] = g;
                picture[slot * 4 + 2] = b;
                picture[slot * 4 + 3] = Number.isFinite(tOp) ? (deep / tOp) : 0;
                continue;
            }

            waterMask[slot] = 1;
            const wid = wt.winner[slot]!;
            const ws = waterSplats[wid]!;

            // Genuine terrain gap check: never let shallow water silently cover missing ground in checks.
            if (!Number.isFinite(tOp)) {
                waterOverGap++;
                if (wCfg.exposeGaps) {
                    picture[slot * 4] = 2.0;
                    picture[slot * 4 + 1] = 0.0;
                    picture[slot * 4 + 2] = 2.0;
                    picture[slot * 4 + 3] = deep / tWt;
                    reactive[slot] = 1;
                    continue;
                }
            }

            const roughW = Math.max(ws.roughness, wCfg.baseRoughness);
            const nv = clamp(dot3(ws.normal, [-vDir[0], -vDir[1], -vDir[2]]), 0, 1);
            const fresnel = 0.02 + 0.98 * Math.pow(1 - nv, 5);
            const reflDir = reflect3(vDir, ws.normal);
            const skyRefl = skySeen(reflDir, sun, 1 - smoothstep(0.05, 0.35, roughW));
            const glint = waterSpecularGlint(ws.normal, vDir, sun, roughW);

            // Screen-space Snell refraction perturbation (0 on flat water) with optional foreground rejection.
            let sampleSlot = slot;
            let refrOffsetPx = 0;
            if (wCfg.refraction > 0 && Number.isFinite(tOp)) {
                const rawPath = clamp((tOp - tWt) * rLen, 0, 2.5);
                // Wave perturbation relative to flat water normal (0, 1, 0): 0 when flat.
                const pxN = ws.normal[0];
                const pyN = ws.normal[1] - 1;
                const pzN = ws.normal[2];
                const nxView = pxN * view.right[0] + pyN * view.right[1] + pzN * view.right[2];
                const nyView = -(pxN * view.up[0] + pyN * view.up[1] + pzN * view.up[2]);
                const scalePx = (focal / Math.max(tWt, 0.25)) * 0.028 * wCfg.refraction * rawPath;
                const offX = nxView * scalePx;
                const offY = nyView * scalePx;
                const rxPx = clamp(Math.round(x + offX), 0, width - 1);
                const ryPx = clamp(Math.round(y + offY), 0, height - 1);
                const candSlot = ryPx * width + rxPx;
                const candZ = opaqueZ[candSlot]!;
                const isForeground = candZ <= tWt + 1e-3;
                if (isForeground) {
                    if (wCfg.rejectForeground) {
                        foregroundRejected++;
                        sampleSlot = slot;
                    } else {
                        foregroundLeaked++;
                        sampleSlot = candSlot;
                        refrOffsetPx = Math.hypot(rxPx - x, ryPx - y);
                    }
                } else {
                    sampleSlot = candSlot;
                    refrOffsetPx = Math.hypot(rxPx - x, ryPx - y);
                }
            }

            const tBed = opaqueZ[sampleSlot]!;
            const pathLen = Number.isFinite(tBed) ? Math.max(0, (tBed - tWt) * rLen) : 20;
            const tr = Math.exp(-wCfg.extinction[0] * pathLen);
            const tg = Math.exp(-wCfg.extinction[1] * pathLen);
            const tb = Math.exp(-wCfg.extinction[2] * pathLen);

            let bedR = opaqueLinear[sampleSlot * 3]!;
            let bedG = opaqueLinear[sampleSlot * 3 + 1]!;
            let bedB = opaqueLinear[sampleSlot * 3 + 2]!;
            if (wCfg.wrongPreHaze && wCfg.airHaze > 0 && Number.isFinite(tBed)) {
                // Negative control: wrongly hazed opaque buffer before water composition.
                [bedR, bedG, bedB] = applyAirHaze(bedR, bedG, bedB, tBed * rLen, wCfg.airHaze, wCfg.airColour);
            }

            const transR = bedR * tr + wCfg.scatter[0] * (1 - tr);
            const transG = bedG * tg + wCfg.scatter[1] * (1 - tg);
            const transB = bedB * tb + wCfg.scatter[2] * (1 - tb);

            let compR = skyRefl[0] * fresnel + glint[0] + (1 - fresnel) * transR;
            let compG = skyRefl[1] * fresnel + glint[1] + (1 - fresnel) * transG;
            let compB = skyRefl[2] * fresnel + glint[2] + (1 - fresnel) * transB;

            // Apply air haze strictly to the air segment [0, t_water * rLen].
            if (wCfg.airHaze > 0) {
                [compR, compG, compB] = applyAirHaze(compR, compG, compB, tWt * rLen, wCfg.airHaze, wCfg.airColour);
            }

            picture[slot * 4] = compR;
            picture[slot * 4 + 1] = compG;
            picture[slot * 4 + 2] = compB;
            // Water depth vs bed depth: write surface depth when water motion is used, bed depth when tracking bed.
            const outZ = wCfg.waterMotion === 'surface' ? tWt : (Number.isFinite(tOp) ? tOp : tWt);
            picture[slot * 4 + 3] = deep / outZ;

            const wdx = ws.pos[0] - ws.prevPos[0];
            const wdy = ws.pos[1] - ws.prevPos[1];
            const wdz = ws.pos[2] - ws.prevPos[2];
            const wSpeed = Math.hypot(wdx, wdy, wdz);
            if (wCfg.waterMotion === 'surface') {
                motion[slot * 3] = wdx;
                motion[slot * 3 + 1] = wdy;
                motion[slot * 3 + 2] = wdz;
            } else {
                // Keep opaque bed motion (0 for stationary bed/stones).
                motion[slot * 3] = 0;
                motion[slot * 3 + 1] = 0;
                motion[slot * 3 + 2] = 0;
            }

            // Reactive mask (FSR2-style): high where rapidly moving specular glints or strong grazing
            // reflections dominate the pixel, while staying low over calm transparent submerged stones so
            // stationary stones retain temporal anti-aliasing. Strictly 0 on dry opaque terrain.
            const glintLum = 0.25 * glint[0] + 0.5 * glint[1] + 0.25 * glint[2];
            const compLum = Math.max(0.25 * compR + 0.5 * compG + 0.25 * compB, 1e-4);
            const glintShare = clamp(glintLum / compLum, 0, 1);
            const grazeAct = smoothstep(0.22, 0.72, fresnel) * 0.75;
            const refrAct = smoothstep(1.2, 4.5, refrOffsetPx) * 0.45;
            const glintAct = smoothstep(0.08, 0.45, glintShare) * 0.95;
            const waveMove = wSpeed > 1e-5 ? smoothstep(0.004, 0.03, wSpeed) * 0.15 : 0;
            reactive[slot] = clamp(Math.max(glintAct, grazeAct, refrAct, waveMove), 0, 1);
        }
    }

    return {
        frame: { width, height, picture, motion, reactive, view, shift, deep, near, exposure },
        opaqueTag,
        waterMask,
        opaqueLinear,
        opaqueZ,
        waterZ,
        rayLen: rayLenArr,
        foregroundRejected,
        foregroundLeaked,
        waterOverGap,
    };
}

/**
 * Supersampled same-time ground truth: renders `spp x spp` subpixel-shifted samples at the exact same scene
 * instant, averages in linear light, and applies `tone.wgsl`. Zero temporal lag, zero history bias.
 */
export function renderSupersampledTruth(
    opaque: readonly SplatPrimitive[],
    waterSplats: readonly SplatPrimitive[],
    opts: Omit<RenderOptions, 'shift'>,
    spp = 4,
): { shown: Float32Array; linear: Float32Array; opaqueTag: Uint8Array; waterMask: Uint8Array } {
    const { width, height } = opts;
    const exposure = opts.exposure ?? 1;
    const n = width * height;
    const acc = new Float32Array(n * 4);
    let centreTag = new Uint8Array(n);
    let centreWater = new Uint8Array(n);
    const total = spp * spp;

    for (let sy = 0; sy < spp; sy++) {
        for (let sx = 0; sx < spp; sx++) {
            // Stratified subpixel offsets across [-0.5, 0.5] in pixel coordinates.
            const shift: [number, number] = [
                (sx + 0.5) / spp - 0.5,
                (sy + 0.5) / spp - 0.5,
            ];
            const r = renderSplats(opaque, waterSplats, { ...opts, shift });
            const pic = r.frame.picture;
            for (let i = 0; i < n * 4; i++) acc[i] = acc[i]! + pic[i]!;
            if (sx === Math.floor(spp / 2) && sy === Math.floor(spp / 2)) {
                centreTag = r.opaqueTag;
                centreWater = r.waterMask;
            }
        }
    }

    const inv = 1 / total;
    const shown = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        acc[i * 4] = acc[i * 4]! * inv;
        acc[i * 4 + 1] = acc[i * 4 + 1]! * inv;
        acc[i * 4 + 2] = acc[i * 4 + 2]! * inv;
        acc[i * 4 + 3] = acc[i * 4 + 3]! * inv;
        shown[i * 3] = toneChannel(acc[i * 4]!, exposure);
        shown[i * 3 + 1] = toneChannel(acc[i * 4 + 1]!, exposure);
        shown[i * 3 + 2] = toneChannel(acc[i * 4 + 2]!, exposure);
    }

    return { shown, linear: acc, opaqueTag: centreTag, waterMask: centreWater };
}
