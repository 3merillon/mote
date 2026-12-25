/**
 * WHY: E4 independent-motion trial (Mote Phase 1 Report, sections 4G and 6).
 * Moves a marked opaque splat patch across a stationary high-contrast picket fence and behind a
 * stationary foreground occluder, comparing camera-only, history rejection, true motion reprojection,
 * and an inverted-velocity negative control against 4x4 supersampled same-time ground truth.
 * Produces an explicit pass/fail gate (`gatePassed`) that gates moving-water trials in E5.
 */
import type { DiffStats, Vec3, View } from './math.ts';
import { DEFAULT_SUN, diffStats, lookView, norm3, spotDiff, spotOf } from './math.ts';
import type { SplatPrimitive } from './raster.ts';
import { renderSplats, renderSupersampledTruth, TAG_MOVING, TAG_OCCLUDER, TAG_PICKET } from './raster.ts';
import type { MotionMode, TemporalConfig } from './temporal.ts';
import { DEFAULT_TEMPORAL, TemporalReference } from './temporal.ts';

export type E4CameraMotion = 'still' | 'strafe-right' | 'strafe-left';

export interface E4SceneState {
    readonly opaque: readonly SplatPrimitive[];
    readonly view: View;
    readonly patchX: number;
    readonly patchY: number;
    readonly patchVelX: number;
}

const E4_Z_PICKET = 0.85;
const E4_Z_PATCH = -0.22;
const E4_Z_OCCLUDER = -1.32;
const E4_EYE_BASE: Vec3 = [0, 1.45, -5.1];
const E4_TARGET_BASE: Vec3 = [0, 1.38, 0];

/** Analytic transform of the moving opaque patch centre at time `t` (seconds). */
export function e4PatchTransform(t: number, frozen = false): { x: number; y: number } {
    const u = frozen ? 0.35 : t;
    // Smooth linear sweep from x = -1.75 m to +1.75 m over 1.2 s with a gentle vertical bob.
    const x = -1.75 + 2.9 * u;
    const y = 1.42 + 0.08 * Math.sin(u * 4.5);
    return { x, y };
}

/** Camera view for frame index `frame` under still or strafing camera motion. */
export function e4CameraView(frame: number, mode: E4CameraMotion): View {
    let shiftX = 0;
    if (mode === 'strafe-right') shiftX = (frame - 20) * 0.032;
    else if (mode === 'strafe-left') shiftX = -(frame - 20) * 0.032;
    const eye: Vec3 = [E4_EYE_BASE[0] + shiftX, E4_EYE_BASE[1], E4_EYE_BASE[2]];
    const target: Vec3 = [E4_TARGET_BASE[0] + shiftX * 0.35, E4_TARGET_BASE[1], E4_TARGET_BASE[2]];
    return lookView(eye, target, Math.PI / 3);
}

/** Builds the stationary picket fence, floor strip, and foreground stone occluder once. */
function buildStaticE4Splats(): SplatPrimitive[] {
    const splats: SplatPrimitive[] = [];

    // High-contrast vertical picket fence across x in [-3.1, 3.1], y in [0.05, 2.75].
    const stepX = 0.044;
    const stepY = 0.048;
    for (let y = 0.08; y <= 2.72; y += stepY) {
        for (let x = -3.1; x <= 3.1; x += stepX) {
            const picketBand = Math.floor((x + 10) / 0.19) % 2 === 0;
            const rail = Math.abs(y - 0.65) < 0.055 || Math.abs(y - 2.15) < 0.055;
            const colour: Vec3 = rail
                ? [0.36, 0.31, 0.25]
                : picketBand
                    ? [0.76, 0.71, 0.60]
                    : [0.045, 0.052, 0.068];
            const pos: Vec3 = [x, y, E4_Z_PICKET];
            splats.push({
                pos,
                prevPos: pos,
                normal: [0, 0, -1],
                bend: 0,
                radius: 0.036,
                colour,
                roughness: 0.62,
                tag: TAG_PICKET,
            });
        }
    }

    // Dark matte ground slab under the fence and pillar.
    for (let z = -2.2; z <= 1.2; z += 0.14) {
        for (let x = -3.4; x <= 3.4; x += 0.14) {
            const checker = ((Math.floor(x * 2) + Math.floor(z * 2)) & 1) === 0;
            const pos: Vec3 = [x, 0.02, z];
            splats.push({
                pos,
                prevPos: pos,
                normal: [0, 1, 0],
                bend: 0,
                radius: 0.12,
                colour: checker ? [0.14, 0.13, 0.11] : [0.10, 0.095, 0.085],
                roughness: 0.85,
                tag: TAG_PICKET,
            });
        }
    }

    // Foreground stationary stone occluder pillar standing strictly in front of the moving patch.
    for (let y = 0.05; y <= 2.75; y += 0.045) {
        for (let x = 0.18; x <= 0.78; x += 0.042) {
            const band = 0.88 + 0.12 * Math.sin(y * 14 + x * 6);
            const pos: Vec3 = [x, y, E4_Z_OCCLUDER];
            splats.push({
                pos,
                prevPos: pos,
                normal: [0, 0, -1],
                bend: 0,
                radius: 0.044,
                colour: [0.46 * band, 0.21 * band, 0.14 * band],
                roughness: 0.55,
                tag: TAG_OCCLUDER,
            });
        }
    }

    return splats;
}

const STATIC_E4 = buildStaticE4Splats();

/** Builds the full E4 scene at time `t` with exact previous material positions at `t - dt`. */
export function buildE4Scene(
    frame: number,
    dt = 1 / 45,
    cameraMode: E4CameraMotion = 'still',
    frozenPatch = false,
): E4SceneState {
    const tNow = frame * dt;
    const tPrev = (frame - 1) * dt;
    const nowT = e4PatchTransform(tNow, frozenPatch);
    const prevT = e4PatchTransform(tPrev, frozenPatch);

    // Anchor using whole-step Spot positions so local offsets never rely on large f32 world metres.
    const anchorNow = spotOf([nowT.x, nowT.y, E4_Z_PATCH]);
    const anchorPrev = spotOf([prevT.x, prevT.y, E4_Z_PATCH]);
    const exactStep = spotDiff(anchorPrev, anchorNow);

    const splats: SplatPrimitive[] = STATIC_E4.slice();
    const halfW = 0.62;
    const halfH = 0.50;
    const step = 0.038;

    for (let ly = -halfH; ly <= halfH; ly += step) {
        for (let lx = -halfW; lx <= halfW; lx += step) {
            const rBoss = Math.hypot(lx - 0.18, ly - 0.06);
            const onBoss = rBoss < 0.18;
            const zBump = onBoss ? -Math.sqrt(Math.max(0, 0.18 * 0.18 - rBoss * rBoss)) * 0.45 : 0;

            // Well-resolved high-contrast diagonal bands (~6 px wide) + crisp crosshair + glossy specular stud.
            const diag = Math.floor((lx + ly + 4) / 0.25) % 2 === 0;
            const cross = Math.abs(lx + 0.20) < 0.052 || Math.abs(ly + 0.08) < 0.048;
            const border = Math.abs(lx) > halfW - 0.07 || Math.abs(ly) > halfH - 0.07;

            let colour: Vec3;
            let roughness = 0.48;
            let normal: Vec3 = [0, 0, -1];
            let bend = 0;

            if (onBoss) {
                // Glossy curved stud that catches a crisp moving sun glint.
                colour = [0.22, 0.34, 0.54];
                roughness = 0.07;
                normal = norm3([(lx - 0.18) * 3.0, (ly - 0.06) * 3.0, -1]);
                bend = 2.6;
            } else if (border) {
                colour = [0.92, 0.88, 0.18];
                roughness = 0.38;
            } else if (cross) {
                colour = [0.94, 0.94, 0.92];
                roughness = 0.32;
            } else if (diag) {
                colour = [0.80, 0.36, 0.07];
                roughness = 0.50;
            } else {
                colour = [0.05, 0.07, 0.11];
                roughness = 0.52;
            }

            const pos: Vec3 = [nowT.x + lx, nowT.y + ly, E4_Z_PATCH + zBump];
            const prevPos: Vec3 = [pos[0] - exactStep[0], pos[1] - exactStep[1], pos[2] - exactStep[2]];
            splats.push({
                pos,
                prevPos,
                normal,
                bend,
                radius: 0.032,
                colour,
                roughness,
                tag: TAG_MOVING,
            });
        }
    }

    return {
        opaque: splats,
        view: e4CameraView(frame, cameraMode),
        patchX: nowT.x,
        patchY: nowT.y,
        patchVelX: exactStep[0] / dt,
    };
}

export interface E4ArmMetrics {
    readonly mode: MotionMode | 'no-upscale';
    readonly wholeMean: number;
    readonly wholeP99: number;
    readonly wakeMean: number;
    readonly wakeP99: number;
    readonly patchMean: number;
    readonly patchP99: number;
    readonly staticPicketMean: number;
    readonly youngShare: number;
}

export interface E4ScenarioResult {
    readonly name: string;
    readonly drawn: readonly [number, number];
    readonly shown: readonly [number, number];
    readonly evalFrames: readonly number[];
    readonly arms: Record<MotionMode | 'no-upscale', E4ArmMetrics>;
    readonly disocclusion?: Record<MotionMode, DiffStats>;
}

export interface E4CheckOutcome {
    readonly name: string;
    readonly pass: boolean;
    readonly detail: string;
}

export interface E4Report {
    readonly scenarios: readonly E4ScenarioResult[];
    readonly stillBitExactMaxDiff: number;
    readonly stationaryShimmer: { readonly cameraOnly: number; readonly trueMotion: number; readonly reject: number };
    readonly spotPrecision: { readonly earthSpotErr: number; readonly f32NaiveErr: number };
    readonly checks: readonly E4CheckOutcome[];
    /** Explicit gate: moving water in E5 is approved only when every E4 gate and negative control passes. */
    readonly gatePassed: boolean;
}

function runE4Scenario(
    name: string,
    drawnW: number,
    drawnH: number,
    shownW: number,
    shownH: number,
    cameraMode: E4CameraMotion,
    totalFrames: number,
    evalFrames: readonly number[],
    disocclusionFrames: readonly number[] = [],
): E4ScenarioResult {
    const dt = 1 / 45;
    const modes: readonly (MotionMode | 'no-upscale')[] = [
        'camera-only', 'reject', 'true-motion', 'inverted-motion', 'no-upscale',
    ];
    const temps = new Map<MotionMode | 'no-upscale', TemporalReference>();
    for (const m of modes) temps.set(m, new TemporalReference(shownW, shownH));

    // Pre-build masks and accumulators over the evaluated frames.
    const acc = new Map<MotionMode | 'no-upscale', {
        wholeMean: number; wholeP99: number;
        wakeMean: number; wakeP99: number;
        patchMean: number; patchP99: number;
        staticMean: number; young: number; count: number;
    }>();
    for (const m of modes) {
        acc.set(m, {
            wholeMean: 0, wholeP99: 0, wakeMean: 0, wakeP99: 0,
            patchMean: 0, patchP99: 0, staticMean: 0, young: 0, count: 0,
        });
    }

    const disAcc = new Map<MotionMode, { sumMean: number; sumP99: number; maxErr: number; count: number; pxCount: number }>();
    for (const m of ['camera-only', 'reject', 'true-motion', 'inverted-motion'] as const) {
        disAcc.set(m, { sumMean: 0, sumP99: 0, maxErr: 0, count: 0, pxCount: 0 });
    }

    const evalSet = new Set(evalFrames);
    const disSet = new Set(disocclusionFrames);
    const shownPixels = shownW * shownH;
    const wakeHistory: Uint8Array[] = [];
    let prevTruthTag: Uint8Array | null = null;

    // Warm up history for 12 frames with the patch stationary at frame 0 before starting motion,
    // matching how a live viewer has settled terrain before an object crosses the scene.
    const warmStart = buildE4Scene(0, dt, cameraMode, false);
    const staticZero: SplatPrimitive[] = warmStart.opaque.map((s) => ({ ...s, prevPos: s.pos }));
    for (let w = 0; w < 12; w++) {
        for (const m of modes) {
            const tr = temps.get(m)!;
            const shift = m === 'no-upscale' ? ([0, 0] as const) : tr.shift(drawnW);
            const rendered = renderSplats(staticZero, [], {
                width: drawnW, height: drawnH, view: warmStart.view, shift, sun: DEFAULT_SUN,
            });
            const cfg: TemporalConfig = {
                ...DEFAULT_TEMPORAL,
                mode: m === 'no-upscale' ? 'camera-only' : m,
                upscale: m !== 'no-upscale',
            };
            tr.step(rendered.frame, cfg);
        }
    }

    for (let f = 0; f < totalFrames; f++) {
        const scene = buildE4Scene(f, dt, cameraMode, false);
        const outputs = new Map<MotionMode | 'no-upscale', { shown: Float32Array; youngShare: number }>();

        // Render once per distinct shift? All temporal modes share the exact same Halton shift at frame f!
        const sharedShift = temps.get('true-motion')!.shift(drawnW);
        const drawnShifted = renderSplats(scene.opaque, [], {
            width: drawnW, height: drawnH, view: scene.view, shift: sharedShift, sun: DEFAULT_SUN,
        });
        const drawnUnshifted = renderSplats(scene.opaque, [], {
            width: drawnW, height: drawnH, view: scene.view, shift: [0, 0], sun: DEFAULT_SUN,
        });

        for (const m of modes) {
            const tr = temps.get(m)!;
            const frameData = m === 'no-upscale' ? drawnUnshifted.frame : drawnShifted.frame;
            const cfg: TemporalConfig = {
                ...DEFAULT_TEMPORAL,
                mode: m === 'no-upscale' ? 'camera-only' : m,
                upscale: m !== 'no-upscale',
            };
            const out = tr.step(frameData, cfg);
            outputs.set(m, { shown: out.shown, youngShare: out.youngShare });
        }

        // Track patch footprint at shown resolution for wake mask (last 5 frames).
        const curTagRender = renderSplats(scene.opaque, [], {
            width: shownW, height: shownH, view: scene.view, shift: [0, 0], sun: DEFAULT_SUN,
        });
        const patchMask = new Uint8Array(shownPixels);
        for (let i = 0; i < shownPixels; i++) {
            if (curTagRender.opaqueTag[i] === TAG_MOVING) patchMask[i] = 1;
        }
        wakeHistory.push(patchMask);
        if (wakeHistory.length > 5) wakeHistory.shift();

        if (evalSet.has(f) || disSet.has(f)) {
            const truth = renderSupersampledTruth(scene.opaque, [], {
                width: shownW, height: shownH, view: scene.view, sun: DEFAULT_SUN,
            }, 4);

            const wakeMask = new Uint8Array(shownPixels);
            const staticMask = new Uint8Array(shownPixels);
            for (let i = 0; i < shownPixels; i++) {
                let inWake = 0;
                for (let k = 0; k < wakeHistory.length; k++) {
                    if (wakeHistory[k]![i]) { inWake = 1; break; }
                }
                wakeMask[i] = inWake;
                if (!inWake && truth.opaqueTag[i] === TAG_PICKET) staticMask[i] = 1;
            }

            if (evalSet.has(f)) {
                for (const m of modes) {
                    const out = outputs.get(m)!;
                    const whole = diffStats(out.shown, truth.shown);
                    const wake = diffStats(out.shown, truth.shown, wakeMask);
                    const patch = diffStats(out.shown, truth.shown, patchMask);
                    const stat = diffStats(out.shown, truth.shown, staticMask);
                    const a = acc.get(m)!;
                    a.wholeMean += whole.mean;
                    a.wholeP99 += whole.p99;
                    a.wakeMean += wake.mean;
                    a.wakeP99 += wake.p99;
                    a.patchMean += patch.mean;
                    a.patchP99 += patch.p99;
                    a.staticMean += stat.mean;
                    a.young += out.youngShare;
                    a.count++;
                }
            }

            if (disSet.has(f) && prevTruthTag !== null) {
                // Disocclusion mask: moving patch pixels emerging right next to the foreground occluder
                // (currently TAG_MOVING, whereas last frame saw TAG_OCCLUDER or TAG_PICKET at that screen pixel).
                const disMask = new Uint8Array(shownPixels);
                for (let i = 0; i < shownPixels; i++) {
                    if (truth.opaqueTag[i] === TAG_MOVING && prevTruthTag[i] !== TAG_MOVING) {
                        disMask[i] = 1;
                    }
                }
                for (const m of ['camera-only', 'reject', 'true-motion', 'inverted-motion'] as const) {
                    const st = diffStats(outputs.get(m)!.shown, truth.shown, disMask);
                    if (st.count > 0) {
                        const d = disAcc.get(m)!;
                        d.sumMean += st.mean;
                        d.sumP99 += st.p99;
                        d.maxErr = Math.max(d.maxErr, st.max);
                        d.pxCount += st.count;
                        d.count++;
                    }
                }
            }

            prevTruthTag = truth.opaqueTag;
        } else {
            prevTruthTag = curTagRender.opaqueTag;
        }
    }

    const arms = {} as Record<MotionMode | 'no-upscale', E4ArmMetrics>;
    for (const m of modes) {
        const a = acc.get(m)!;
        const c = Math.max(1, a.count);
        arms[m] = {
            mode: m,
            wholeMean: a.wholeMean / c,
            wholeP99: a.wholeP99 / c,
            wakeMean: a.wakeMean / c,
            wakeP99: a.wakeP99 / c,
            patchMean: a.patchMean / c,
            patchP99: a.patchP99 / c,
            staticPicketMean: a.staticMean / c,
            youngShare: a.young / c,
        };
    }

    let disocclusion: Record<MotionMode, DiffStats> | undefined;
    if (disocclusionFrames.length > 0) {
        disocclusion = {} as Record<MotionMode, DiffStats>;
        for (const m of ['camera-only', 'reject', 'true-motion', 'inverted-motion'] as const) {
            const d = disAcc.get(m)!;
            const c = Math.max(1, d.count);
            disocclusion[m] = {
                mean: d.sumMean / c,
                p95: d.sumP99 / c,
                p99: d.sumP99 / c,
                max: d.maxErr,
                count: d.pxCount,
            };
        }
    }

    return {
        name,
        drawn: [drawnW, drawnH],
        shown: [shownW, shownH],
        evalFrames,
        arms,
        disocclusion,
    };
}

/** Runs the complete E4 quantitative suite and returns metrics, checks, and the moving-water gate. */
export function runE4Suite(): E4Report {
    const W = 216;
    const H = 120;
    const UP_W = 144; // 2/3 lines drawn -> 216 x 120 shown (matches key I ratio)
    const UP_H = 80;

    // 1. Earth-scale Spot precision check: 4 mm displacement at 6,371,000 m radius.
    const trueDelta = 0.004;
    const earthBase = 6371000.125;
    const spotA = spotOf([earthBase, 1.7, 0]);
    const spotB = spotOf([earthBase + trueDelta, 1.7, 0]);
    const recoveredSpot = spotDiff(spotA, spotB)[0];
    const earthSpotErr = Math.abs(recoveredSpot - trueDelta);
    const f32NaiveDelta = Math.fround(earthBase + trueDelta) - Math.fround(earthBase);
    const f32NaiveErr = Math.abs(f32NaiveDelta - trueDelta);

    // 2. Native still camera: picket sweep (frames 10, 14, 18) + occluder emergence (frames 34, 36, 38).
    const nativeStill = runE4Scenario(
        'Still camera, native (216x120)',
        W, H, W, H, 'still', 42, [10, 14, 18, 36, 38], [34, 36, 38],
    );

    // 3. 2/3 upscaling still camera (key I: 144x80 drawn -> 216x120 shown).
    const upscaleStill = runE4Scenario(
        'Still camera, 2/3 upscale (144x80 -> 216x120)',
        UP_W, UP_H, W, H, 'still', 42, [10, 14, 18, 36, 38], [34, 36, 38],
    );

    // 4. Strafing right and strafing left with moving patch.
    const strafeRight = runE4Scenario(
        'Camera strafe right + moving patch (216x120)',
        W, H, W, H, 'strafe-right', 26, [12, 16, 20],
    );
    const strafeLeft = runE4Scenario(
        'Camera strafe left + moving patch (216x120)',
        W, H, W, H, 'strafe-left', 26, [12, 16, 20],
    );

    // 5. Still-scene bit-exactness: when patch is frozen (delta_p = 0), true-motion === camera-only.
    const camStill = new TemporalReference(W, H);
    const truStill = new TemporalReference(W, H);
    let stillBitExactMaxDiff = 0;
    for (let f = 0; f < 18; f++) {
        const sc = buildE4Scene(f, 1 / 45, 'still', true);
        const shift = camStill.shift(W);
        const r = renderSplats(sc.opaque, [], { width: W, height: H, view: sc.view, shift, sun: DEFAULT_SUN });
        const a = camStill.step(r.frame, { ...DEFAULT_TEMPORAL, mode: 'camera-only' });
        const b = truStill.step(r.frame, { ...DEFAULT_TEMPORAL, mode: 'true-motion' });
        stillBitExactMaxDiff = Math.max(stillBitExactMaxDiff, diffStats(a.shown, b.shown).max);
    }

    // 6. Stationary picket shimmer while the moving patch crosses elsewhere in the frame.
    const shimCam = new TemporalReference(W, H);
    const shimTru = new TemporalReference(W, H);
    const shimRej = new TemporalReference(W, H);
    let lastCam: Float32Array | null = null;
    let lastTru: Float32Array | null = null;
    let lastRej: Float32Array | null = null;
    let sumCam = 0, sumTru = 0, sumRej = 0, shimFrames = 0;
    // Left-edge picket region untouched by patch during frames 20..32 (patch is on the right half).
    const farPicketMask = new Uint8Array(W * H);
    for (let y = Math.floor(H * 0.2); y < Math.floor(H * 0.75); y++) {
        for (let x = Math.floor(W * 0.05); x < Math.floor(W * 0.28); x++) farPicketMask[y * W + x] = 1;
    }
    for (let f = 0; f < 32; f++) {
        const sc = buildE4Scene(f, 1 / 45, 'still', false);
        const shift = shimCam.shift(W);
        const r = renderSplats(sc.opaque, [], { width: W, height: H, view: sc.view, shift, sun: DEFAULT_SUN });
        const oCam = shimCam.step(r.frame, { ...DEFAULT_TEMPORAL, mode: 'camera-only' }).shown;
        const oTru = shimTru.step(r.frame, { ...DEFAULT_TEMPORAL, mode: 'true-motion' }).shown;
        const oRej = shimRej.step(r.frame, { ...DEFAULT_TEMPORAL, mode: 'reject' }).shown;
        if (f >= 20 && lastCam && lastTru && lastRej) {
            sumCam += diffStats(oCam, lastCam, farPicketMask).mean;
            sumTru += diffStats(oTru, lastTru, farPicketMask).mean;
            sumRej += diffStats(oRej, lastRej, farPicketMask).mean;
            shimFrames++;
        }
        lastCam = oCam;
        lastTru = oTru;
        lastRej = oRej;
    }
    const stationaryShimmer = {
        cameraOnly: sumCam / Math.max(1, shimFrames),
        trueMotion: sumTru / Math.max(1, shimFrames),
        reject: sumRej / Math.max(1, shimFrames),
    };

    const checks: E4CheckOutcome[] = [];
    const add = (name: string, pass: boolean, detail: string): void => { checks.push({ name, pass, detail }); };

    add(
        'Earth-scale Spot delta preserves sub-centimetre motion (naive f32 fails)',
        earthSpotErr < 1e-6 && f32NaiveErr >= 0.003,
        `Spot error ${(earthSpotErr * 1000).toFixed(4)} mm vs naive f32 error ${(f32NaiveErr * 1000).toFixed(2)} mm on 4 mm step at 6,371 km`,
    );

    const ns = nativeStill.arms;
    add(
        'Native still camera: true motion beats camera-only in wake/trail error',
        ns['true-motion'].wakeMean < ns['camera-only'].wakeMean * 0.70
            && ns['true-motion'].patchMean < ns['camera-only'].patchMean * 0.65,
        `wake mean ${ns['true-motion'].wakeMean.toFixed(2)} vs camera-only ${ns['camera-only'].wakeMean.toFixed(2)} `
            + `(p99 ${ns['true-motion'].wakeP99.toFixed(1)} vs ${ns['camera-only'].wakeP99.toFixed(1)}); `
            + `patch ${ns['true-motion'].patchMean.toFixed(2)} vs ${ns['camera-only'].patchMean.toFixed(2)}`,
    );

    add(
        'Native still camera: true motion beats history rejection on the moving patch (mean and edge p99)',
        ns['true-motion'].patchMean < ns['reject'].patchMean
            && ns['true-motion'].patchP99 < ns['reject'].patchP99 * 0.90,
        `moving patch mean ${ns['true-motion'].patchMean.toFixed(2)} (p99 ${ns['true-motion'].patchP99.toFixed(1)}) `
            + `vs reject ${ns['reject'].patchMean.toFixed(2)} (p99 ${ns['reject'].patchP99.toFixed(1)}), `
            + `no-upscale ${ns['no-upscale'].patchMean.toFixed(2)} (p99 ${ns['no-upscale'].patchP99.toFixed(1)})`,
    );

    add(
        'Negative control: inverted velocity fails decisively against true motion on moving patch and wake',
        ns['inverted-motion'].patchMean > ns['true-motion'].patchMean * 1.6
            && ns['inverted-motion'].patchP99 > ns['true-motion'].patchP99 * 1.4
            && ns['inverted-motion'].wakeMean > ns['true-motion'].wakeMean * 1.3,
        `inverted patch ${ns['inverted-motion'].patchMean.toFixed(2)} / p99 ${ns['inverted-motion'].patchP99.toFixed(1)} `
            + `(wake ${ns['inverted-motion'].wakeMean.toFixed(2)}) vs true ${ns['true-motion'].patchMean.toFixed(2)} / p99 ${ns['true-motion'].patchP99.toFixed(1)} `
            + `(wake ${ns['true-motion'].wakeMean.toFixed(2)}); note camera-only still has STILL_RELAX widening (${ns['camera-only'].patchMean.toFixed(2)})`,
    );

    const us = upscaleStill.arms;
    add(
        '2/3 upscale (key I): true motion beats both camera-only and history rejection',
        us['true-motion'].wakeMean < us['camera-only'].wakeMean * 0.72
            && us['true-motion'].patchMean < us['reject'].patchMean * 0.90
            && us['inverted-motion'].patchMean > us['true-motion'].patchMean * 1.5,
        `patch mean true ${us['true-motion'].patchMean.toFixed(2)} (p99 ${us['true-motion'].patchP99.toFixed(1)}), `
            + `reject ${us['reject'].patchMean.toFixed(2)} (p99 ${us['reject'].patchP99.toFixed(1)}), `
            + `camera-only ${us['camera-only'].patchMean.toFixed(2)}, inverted ${us['inverted-motion'].patchMean.toFixed(2)}`,
    );

    const dis = nativeStill.disocclusion!;
    add(
        'Occluder emergence (disocclusion): true motion beats camera-only and inverted control',
        dis['true-motion'].mean < dis['camera-only'].mean * 0.85
            && dis['inverted-motion'].mean > dis['true-motion'].mean * 1.25,
        `newly uncovered patch edge mean: true ${dis['true-motion'].mean.toFixed(2)}, reject ${dis['reject'].mean.toFixed(2)}, `
            + `camera-only ${dis['camera-only'].mean.toFixed(2)}, inverted ${dis['inverted-motion'].mean.toFixed(2)} (${dis['true-motion'].count} px)`,
    );

    const sr = strafeRight.arms;
    const sl = strafeLeft.arms;
    add(
        'Strafing camera (left and right): true motion beats camera-only and inverted control',
        sr['true-motion'].wakeMean < sr['camera-only'].wakeMean * 0.75
            && sl['true-motion'].wakeMean < sl['camera-only'].wakeMean * 0.75
            && sr['inverted-motion'].patchMean > sr['true-motion'].patchMean * 1.4
            && sl['inverted-motion'].patchMean > sl['true-motion'].patchMean * 1.4,
        `strafe-right wake ${sr['true-motion'].wakeMean.toFixed(2)} vs cam ${sr['camera-only'].wakeMean.toFixed(2)} (inv ${sr['inverted-motion'].wakeMean.toFixed(2)}); `
            + `strafe-left wake ${sl['true-motion'].wakeMean.toFixed(2)} vs cam ${sl['camera-only'].wakeMean.toFixed(2)} (inv ${sl['inverted-motion'].wakeMean.toFixed(2)})`,
    );

    add(
        'Still-scene non-regression: zero delta matches camera-only bit for bit, no extra stationary shimmer',
        stillBitExactMaxDiff === 0 && stationaryShimmer.trueMotion <= stationaryShimmer.cameraOnly + 0.05,
        `frozen max diff ${stillBitExactMaxDiff.toFixed(4)} of 255; stationary picket shimmer `
            + `true ${stationaryShimmer.trueMotion.toFixed(3)} vs camera-only ${stationaryShimmer.cameraOnly.toFixed(3)}`,
    );

    const gatePassed = checks.every((c) => c.pass);
    return {
        scenarios: [nativeStill, upscaleStill, strafeRight, strafeLeft],
        stillBitExactMaxDiff,
        stationaryShimmer,
        spotPrecision: { earthSpotErr, f32NaiveErr },
        checks,
        gatePassed,
    };
}
