/**
 * WHY: E5 shallow-pool experiment (Mote Phase 1 Report, sections 4G, 6, and 7).
 * Compares flat, normal-only, and displaced wave variants over a sloping basin with a calibrated
 * submerged ruler, submerged stones, a protruding foreground rock, and an optional terrain gap.
 * Verifies depth ordering, linear-light Beer-Lambert optical thickness, air-segment haze separation,
 * foreground-rock refraction rejection (with unguarded negative control), gap exposure, unresolved
 * wave-slope roughness filtering, and moving-water temporal stability gated on E4 evidence.
 */
import type { Vec3, View } from './math.ts';
import {
    clamp, diffStats, dot3, lookView, norm3, reflect3,
    skySeen, smoothstep, spotDiff, spotOf, SUNLIGHT,
} from './math.ts';
import type { SplatPrimitive, WaterSettings } from './raster.ts';
import {
    DEFAULT_WATER, renderSplats, renderSupersampledTruth,
    TAG_BANK, TAG_BED, TAG_FOREGROUND_ROCK, TAG_RULER, TAG_SUBMERGED_STONE, TAG_WATER,
} from './raster.ts';
import type { MotionMode, TemporalConfig } from './temporal.ts';
import { DEFAULT_TEMPORAL, TemporalReference } from './temporal.ts';

export type WaveVariant = 'flat' | 'normal-only' | 'displaced';
export type E5CameraPreset = 'bank-graze' | 'ruler-oblique' | 'strafe';

export interface WaveComponent {
    readonly dirX: number;
    readonly dirZ: number;
    readonly wavelength: number;
    readonly amplitude: number;
    readonly speed: number;
    readonly steepness: number;
    readonly phase0: number;
}

/** Small analytic Gerstner-like wave sum evaluated from stable rest coordinates (u0, v0). */
export const POOL_WAVES: readonly WaveComponent[] = [
    { dirX: 0.84, dirZ: -0.54, wavelength: 1.45, amplitude: 0.038, speed: 1.75, steepness: 0.45, phase0: 0.3 },
    { dirX: -0.45, dirZ: -0.89, wavelength: 0.78, amplitude: 0.018, speed: 2.25, steepness: 0.38, phase0: 1.7 },
    { dirX: 0.32, dirZ: 0.95, wavelength: 0.42, amplitude: 0.0085, speed: 2.85, steepness: 0.28, phase0: 2.6 },
    { dirX: -0.92, dirZ: 0.39, wavelength: 0.20, amplitude: 0.0036, speed: 3.60, steepness: 0.22, phase0: 4.1 },
];

export interface WaveSample {
    readonly pos: Vec3;
    readonly normal: Vec3;
    /** Effective roughness combining base roughness with unresolved high-frequency wave slope variance. */
    readonly roughness: number;
    /** Analytical variance of unresolved wave slopes (for distance filtering checks). */
    readonly unresolvedSlopeVar: number;
}

/**
 * Evaluates a water surface point at rest coordinate (u0, v0), time `t`, and local splat spacing `spacing`.
 * Waves whose wavelength is near or smaller than `2 * spacing` attenuate geometrically and fold their
 * slope variance into roughness so distant water never sparkles with aliased highlights.
 */
export function evalWave(
    u0: number,
    v0: number,
    t: number,
    variant: WaveVariant,
    spacing = 0.055,
    baseRoughness = 0.04,
    ampScale = 1,
): WaveSample {
    if (variant === 'flat') {
        return { pos: [u0, 0, v0], normal: [0, 1, 0], roughness: baseRoughness, unresolvedSlopeVar: 0 };
    }

    let dx = 0;
    let dy = 0;
    let dz = 0;
    let slopeX = 0;
    let slopeZ = 0;
    let unresolvedVar = 0;

    for (let i = 0; i < POOL_WAVES.length; i++) {
        const w = POOL_WAVES[i]!;
        const k = (2 * Math.PI) / w.wavelength;
        const a = w.amplitude * ampScale;
        // Resolve share: 1 when wavelength >> 2*spacing, smoothly dropping to 0 when unresolved.
        const resolved = smoothstep(spacing * 1.4, spacing * 4.5, w.wavelength);
        const phase = k * (w.dirX * u0 + w.dirZ * v0) + w.speed * t + w.phase0;
        const s = Math.sin(phase);
        const c = Math.cos(phase);

        const aRes = a * resolved;
        if (variant === 'displaced') {
            const q = w.steepness / (k * Math.max(a, 1e-5) * POOL_WAVES.length);
            dx -= q * aRes * w.dirX * s;
            dz -= q * aRes * w.dirZ * s;
            dy += aRes * c;
        }
        slopeX += -k * aRes * w.dirX * s;
        slopeZ += -k * aRes * w.dirZ * s;

        // Unresolved share folds mean-square slope `(k * a_unres)^2 / 2` into surface roughness.
        const aUnres = a * (1 - resolved);
        const ka = k * aUnres;
        unresolvedVar += 0.5 * ka * ka;
    }

    const normal = norm3([-slopeX, 1, -slopeZ]);
    const roughness = clamp(Math.sqrt(baseRoughness * baseRoughness + unresolvedVar * 2.2), baseRoughness, 0.72);
    return {
        pos: [u0 + dx, dy, v0 + dz],
        normal,
        roughness,
        unresolvedSlopeVar: unresolvedVar,
    };
}

/** Sloping pool bed height y(x, z): dry bank (>0) for z < -0.95, deepening by 26 cm per metre. */
export function poolBedHeight(x: number, z: number): number {
    // Gentle bank slope along z so wave crests visibly advance and recede along the shoreline.
    const along = -0.26 * (z + 0.95);
    const sideLift = Math.max(0, Math.abs(x) - 1.55) * 0.48;
    const micro = 0.012 * Math.sin(x * 2.7 + z * 1.9);
    return clamp(along + sideLift + micro, -1.55, 0.72);
}

/** Sun direction chosen to cast a strong readable glint across the pool from the bank view. */
export const E5_SUN: Vec3 = norm3([0.18, 0.42, 0.89]);

export function e5CameraView(preset: E5CameraPreset, frame = 0): View {
    if (preset === 'bank-graze') {
        // Standing by the bank, gazing at a grazing angle across the shoreline, rock, stones, and ruler.
        return lookView([0.05, 0.74, -2.55], [0.05, -0.05, 0.95], Math.PI / 3);
    }
    if (preset === 'strafe') {
        const sx = (frame - 12) * 0.028;
        return lookView([0.05 + sx, 1.05, -2.35], [0.05 + sx * 0.4, -0.22, 0.70], Math.PI / 3);
    }
    // Oblique view looking clearly down onto the submerged ruler, submerged stones, and foreground rock.
    return lookView([-0.15, 1.55, -2.15], [0.02, -0.32, 0.65], Math.PI / 3);
}

export interface E5SceneOptions {
    readonly variant: WaveVariant;
    readonly t: number;
    readonly dt?: number;
    readonly spacing?: number;
    readonly ampScale?: number;
    readonly injectGap?: boolean;
}

/** Builds the opaque basin, calibrated submerged ruler, submerged stones, foreground rock, and water splats. */
export function buildE5Scene(opts: E5SceneOptions): {
    readonly opaque: readonly SplatPrimitive[];
    readonly water: readonly SplatPrimitive[];
} {
    const dt = opts.dt ?? 1 / 45;
    const spacing = opts.spacing ?? 0.058;
    const ampScale = opts.ampScale ?? 1;
    const opaque: SplatPrimitive[] = [];
    const water: SplatPrimitive[] = [];

    // 1. Sloping pool bed and dry banks.
    const bedStep = 0.068;
    for (let z = -2.15; z <= 2.65; z += bedStep) {
        for (let x = -2.25; x <= 2.25; x += bedStep) {
            // Optional intentional terrain gap under water (must never be hidden by shallow water in checks).
            if (opts.injectGap && x >= -1.22 && x <= -0.78 && z >= 0.45 && z <= 0.92) continue;

            // Leave a clean strip for the high-resolution calibrated ruler.
            const onRuler = x >= -0.59 && x <= -0.17 && z >= -1.20 && z <= 2.40;
            if (onRuler) continue;

            const y = poolBedHeight(x, z);
            const hL = poolBedHeight(x - 0.04, z);
            const hR = poolBedHeight(x + 0.04, z);
            const hD = poolBedHeight(x, z - 0.04);
            const hU = poolBedHeight(x, z + 0.04);
            const n = norm3([hL - hR, 0.08, hD - hU]);
            const dry = y > 0.04;
            const grain = 0.90 + 0.10 * Math.sin(x * 11 + z * 9);
            const colour: Vec3 = dry
                ? [0.46 * grain, 0.40 * grain, 0.31 * grain]
                : [0.34 * grain, 0.30 * grain, 0.23 * grain];
            const pos: Vec3 = [x, y, z];
            opaque.push({
                pos,
                prevPos: pos,
                normal: n,
                bend: 0,
                radius: bedStep * 1.27,
                colour,
                roughness: dry ? 0.86 : 0.72,
                tag: dry ? TAG_BANK : TAG_BED,
            });
        }
    }

    // A grazing ray through water must hit ground even beyond the far edge
    // of the sloping bed. Leave the dry bank by the camera open.
    for (let end = 0; end < 3; end++) {
        const n: Vec3 = end === 0 ? [0, 0, -1] : end === 1 ? [1, 0, 0] : [-1, 0, 0];
        for (let k = -2.24; k < (end === 0 ? 2.30 : 2.7); k += bedStep) {
            const x = end === 0 ? k : end === 1 ? -2.2 : 2.2;
            const z = end === 0 ? 2.65 : k;
            for (let y = poolBedHeight(x, z) - bedStep; y < 0.22; y += bedStep) {
                const pos: Vec3 = [x, y, z];
                opaque.push({
                    pos, prevPos: pos, normal: n, bend: 0, radius: bedStep * 1.15,
                    colour: [0.38, 0.34, 0.28], roughness: 0.8, tag: TAG_BANK,
                });
            }
        }
    }

    // 2. Calibrated submerged ruler along x in [-0.62, -0.14], z in [-1.25, 2.45].
    // Smooth linear slope y = -0.26 * (z + 0.95) with alternating high-contrast neutral bands every 0.15 m vertical depth.
    const rStep = 0.042;
    const rulerNormal = norm3([0, 1, 0.26]);
    for (let z = -1.22; z <= 2.42; z += rStep) {
        const y = -0.26 * (z + 0.95);
        const depth = -y; // positive below y=0
        const band = Math.floor((depth + 10) / 0.15) % 2 === 0;
        for (let x = -0.60; x <= -0.16; x += rStep) {
            const edgeMark = Math.abs(x + 0.38) > 0.18;
            const colour: Vec3 = edgeMark
                ? [0.18, 0.18, 0.18]
                : band
                    ? [0.84, 0.84, 0.84]
                    : [0.09, 0.09, 0.09];
            const pos: Vec3 = [x, y + 0.008, z];
            opaque.push({
                pos,
                prevPos: pos,
                normal: rulerNormal,
                bend: 0,
                radius: rStep * 1.18,
                colour,
                roughness: 0.78,
                tag: TAG_RULER,
            });
        }
    }

    // 3. Submerged stones resting on the bed under shallow water (must stay sharp and stationary!).
    const stones: readonly { cx: number; cz: number; r: number; col: Vec3 }[] = [
        { cx: 0.24, cz: -0.05, r: 0.16, col: [0.76, 0.52, 0.24] },
        { cx: 0.72, cz: 0.62, r: 0.21, col: [0.68, 0.64, 0.56] },
        { cx: -0.95, cz: 0.05, r: 0.18, col: [0.58, 0.42, 0.26] },
    ];
    for (const st of stones) {
        const baseY = poolBedHeight(st.cx, st.cz) + st.r * 0.42;
        const rows = 8;
        const cols = 14;
        for (let j = 0; j < rows; j++) {
            const phi = ((j + 0.5) / rows) * Math.PI * 0.58; // upper hemisphere resting on bed
            const sp = Math.sin(phi);
            const cp = Math.cos(phi);
            for (let i = 0; i < cols; i++) {
                const th = (i / cols) * Math.PI * 2;
                const nx = sp * Math.cos(th);
                const ny = cp;
                const nz = sp * Math.sin(th);
                const pos: Vec3 = [st.cx + nx * st.r, baseY + ny * st.r * 0.72, st.cz + nz * st.r];
                const stripe = ((i + j) & 1) === 0 ? 1.0 : 0.72;
                opaque.push({
                    pos,
                    prevPos: pos,
                    normal: norm3([nx, ny / 0.72, nz]),
                    bend: 1 / st.r,
                    radius: st.r * 0.42,
                    colour: [st.col[0] * stripe, st.col[1] * stripe, st.col[2] * stripe],
                    roughness: 0.58,
                    tag: TAG_SUBMERGED_STONE,
                });
            }
        }
    }

    // 4. Protruding foreground rock standing in the pool and rising well above the surface (bright crimson
    // so any naive refraction bleed into the deeper water immediately behind it is unmistakable!).
    const rockCx = 0.42;
    const rockCz = 0.08;
    const rockR = 0.30;
    const rockBaseY = -0.26;
    for (let j = 0; j < 14; j++) {
        const phi = ((j + 0.5) / 14) * Math.PI * 0.65;
        const sp = Math.sin(phi);
        const cp = Math.cos(phi);
        for (let i = 0; i < 20; i++) {
            const th = (i / 20) * Math.PI * 2;
            const nx = sp * Math.cos(th);
            const ny = cp;
            const nz = sp * Math.sin(th);
            const pos: Vec3 = [rockCx + nx * rockR, rockBaseY + ny * 0.82, rockCz + nz * rockR * 0.85];
            opaque.push({
                pos,
                prevPos: pos,
                normal: norm3([nx, ny * 0.50, nz]),
                bend: 1 / rockR,
                radius: 0.11,
                colour: [0.86, 0.12, 0.08],
                roughness: 0.45,
                tag: TAG_FOREGROUND_ROCK,
            });
        }
    }

    // 5. Water surface splats from stable rest coordinates (u0, v0), with exact previous-frame positions via Spot.
    for (let v0 = -1.35; v0 <= 2.75; v0 += spacing) {
        for (let u0 = -2.30; u0 <= 2.30; u0 += spacing) {
            const nowW = evalWave(u0, v0, opts.t, opts.variant, spacing, 0.04, ampScale);
            const prevW = evalWave(u0, v0, opts.t - dt, opts.variant, spacing, 0.04, ampScale);
            const sNow = spotOf(nowW.pos);
            const sPrev = spotOf(prevW.pos);
            const step = spotDiff(sPrev, sNow);
            water.push({
                pos: nowW.pos,
                prevPos: [nowW.pos[0] - step[0], nowW.pos[1] - step[1], nowW.pos[2] - step[2]],
                normal: nowW.normal,
                geomNormal: opts.variant === 'displaced' ? nowW.normal : [0, 1, 0],
                bend: 0,
                radius: spacing * 0.82,
                colour: [0.02, 0.06, 0.08],
                roughness: nowW.roughness,
                tag: TAG_WATER,
            });
        }
    }

    return { opaque, water };
}

export interface RulerOpticalCheck {
    readonly pixelsTested: number;
    readonly maxLinearErr: number;
    readonly meanLinearErr: number;
    readonly wrongPreHazeMeanErr: number;
    readonly wrongExtinctionMeanErr: number;
    readonly shallowRedBlueRatio: number;
    readonly deepRedBlueRatio: number;
}

export interface VariantCompareRow {
    readonly variant: WaveVariant;
    readonly waterlineTravelPx: number;
    readonly waterlineMinRow: number;
    readonly waterlineMaxRow: number;
    readonly meanPathLenRuler: number;
    readonly pathLenDeltaCrestTrough: number;
    readonly grazingDiffVsFlat: number;
}

export interface WaterTemporalArm {
    readonly label: string;
    readonly submergedStoneMean: number;
    readonly submergedStoneP99: number;
    readonly glintMean: number;
    readonly waterAllMean: number;
    readonly waterAllP99: number;
    readonly dryBankDiffVsCameraOnly: number;
}

export interface E5CheckOutcome {
    readonly name: string;
    readonly pass: boolean;
    readonly detail: string;
}

export interface E5Report {
    readonly e4GateCleared: boolean;
    readonly rulerOptical: RulerOpticalCheck;
    readonly refractionCheck: {
        readonly guardedLeaked: number;
        readonly guardedRejected: number;
        readonly unguardedLeaked: number;
        readonly unguardedEdgeErr: number;
        readonly rockOverwrittenPx: number;
    };
    readonly gapCheck: {
        readonly waterOverGapPx: number;
        readonly exposedMagentaPx: number;
    };
    readonly variants: readonly VariantCompareRow[];
    readonly slopeFilterCheck: {
        readonly nearRoughness: number;
        readonly farRoughness: number;
        readonly nearUnresolvedVar: number;
        readonly farUnresolvedVar: number;
    };
    readonly temporalDisplaced: readonly WaterTemporalArm[];
    readonly temporalNormalOnly: readonly WaterTemporalArm[];
    readonly checks: readonly E5CheckOutcome[];
    readonly allPassed: boolean;
}

/** Analytical reference radiance for a single water pixel (no refraction) to check Beer-Lambert + Fresnel + air haze. */
function expectedWaterRadiance(
    bedLinear: Vec3,
    pathLen: number,
    airDist: number,
    nWater: Vec3,
    viewDir: Vec3,
    sunDir: Vec3,
    roughW: number,
    wCfg: WaterSettings,
): Vec3 {
    const r = Math.max(roughW, wCfg.baseRoughness);
    const nv = clamp(dot3(nWater, [-viewDir[0], -viewDir[1], -viewDir[2]]), 0, 1);
    const fresnel = 0.02 + 0.98 * Math.pow(1 - nv, 5);
    const reflDir = reflect3(viewDir, nWater);
    const skyRefl = skySeen(reflDir, sunDir, 1 - smoothstep(0.05, 0.35, r));

    // Specular glint matching raster.ts
    const v: Vec3 = [-viewDir[0], -viewDir[1], -viewDir[2]];
    const h = norm3([sunDir[0] + v[0], sunDir[1] + v[1], sunDir[2] + v[2]]);
    const nl = Math.max(dot3(nWater, sunDir), 0);
    const nvSafe = Math.max(dot3(nWater, v), 1e-3);
    const nh = Math.max(dot3(nWater, h), 0);
    const a2 = r * r * r * r;
    const denom = nh * nh * (a2 - 1) + 1;
    const k = (r + 1) * (r + 1) / 8;
    const shape = a2 / (3.14159 * denom * denom) / (4 * (nl * (1 - k) + k) * (nvSafe * (1 - k) + k));
    const vh = clamp(dot3(v, h), 0, 1);
    const edge = 0.02 + 0.98 * Math.pow(clamp(1 - vh, 0, 1), 5);
    const spec = Math.min(shape * edge, 40) * nl;

    const out: Vec3 = [0, 0, 0];
    const airT = wCfg.airHaze > 0 ? Math.exp(-wCfg.airHaze * airDist) : 1;
    for (let c = 0; c < 3; c++) {
        const transT = Math.exp(-wCfg.extinction[c]! * pathLen);
        const trans = bedLinear[c]! * transT + wCfg.scatter[c]! * (1 - transT);
        const comp = skyRefl[c]! * fresnel + SUNLIGHT[c]! * spec + (1 - fresnel) * trans;
        out[c] = comp * airT + wCfg.airColour[c]! * (1 - airT);
    }
    return out;
}

/** Measures the minimum and maximum screen row of the shoreline along the sloping bank over a wave cycle. */
function measureWaterline(variant: WaveVariant, w: number, h: number): { minRow: number; maxRow: number; travel: number } {
    const view = e5CameraView('bank-graze');
    const colStart = Math.floor(w * 0.22);
    const colEnd = Math.floor(w * 0.42);
    let minMeanRow = Infinity;
    let maxMeanRow = -Infinity;

    for (let step = 0; step < 12; step++) {
        const t = step * 0.22;
        const sc = buildE5Scene({ variant, t, spacing: 0.055 });
        const r = renderSplats(sc.opaque, sc.water, {
            width: w, height: h, view, shift: [0, 0], sun: E5_SUN,
            water: { ...DEFAULT_WATER, refraction: 0 },
        });
        let rowSum = 0;
        let rowCount = 0;
        for (let x = colStart; x <= colEnd; x++) {
            // Find the lowest (largest y, closest to viewer/bank) water pixel in this column.
            let shoreY = -1;
            for (let y = h - 1; y >= 0; y--) {
                if (r.waterMask[y * w + x]) { shoreY = y; break; }
            }
            if (shoreY >= 0) {
                rowSum += shoreY;
                rowCount++;
            }
        }
        if (rowCount > 0) {
            const meanRow = rowSum / rowCount;
            if (meanRow < minMeanRow) minMeanRow = meanRow;
            if (meanRow > maxMeanRow) maxMeanRow = meanRow;
        }
    }
    return {
        minRow: minMeanRow,
        maxRow: maxMeanRow,
        travel: Number.isFinite(minMeanRow) ? (maxMeanRow - minMeanRow) : 0,
    };
}

/** Runs temporal stability comparison on moving water for a given wave variant. */
function runWaterTemporal(variant: WaveVariant, w: number, h: number): WaterTemporalArm[] {
    const view = e5CameraView('ruler-oblique');
    const dt = 1 / 45;
    const totalFrames = 22;
    const evalFrames = new Set([12, 16, 20]);

    interface ArmSpec {
        readonly label: string;
        readonly waterMotion: 'surface' | 'bed';
        readonly mode: MotionMode;
        readonly useReactive: boolean;
    }
    const specs: readonly ArmSpec[] = [
        { label: 'camera-only (bed depth)', waterMotion: 'bed', mode: 'camera-only', useReactive: false },
        { label: 'surface-motion only', waterMotion: 'surface', mode: 'true-motion', useReactive: false },
        { label: 'reactive + bed motion', waterMotion: 'bed', mode: 'true-motion', useReactive: true },
        { label: 'reject water history', waterMotion: 'bed', mode: 'reject', useReactive: true },
    ];

    const temps = specs.map(() => new TemporalReference(w, h));
    // At this fixed camera a receding wave can leave history on newly dry sand.
    // Only ground which has stayed dry for the entire run is a static control.
    const touched = new Uint8Array(w * h);
    const stats = specs.map(() => ({
        stoneMean: 0, stoneP99: 0, glintMean: 0, waterMean: 0, waterP99: 0, bankDiff: 0, count: 0,
    }));

    for (let f = 0; f < totalFrames; f++) {
        const sc = buildE5Scene({ variant, t: f * dt, dt, spacing: 0.062 });
        const shift = temps[0]!.shift(w);

        const rBed = renderSplats(sc.opaque, sc.water, {
            width: w, height: h, view, shift, sun: E5_SUN,
            water: { ...DEFAULT_WATER, waterMotion: 'bed', refraction: 10, rejectForeground: true },
        });
        const rSurf = renderSplats(sc.opaque, sc.water, {
            width: w, height: h, view, shift, sun: E5_SUN,
            water: { ...DEFAULT_WATER, waterMotion: 'surface', refraction: 10, rejectForeground: true },
        });

        for (let i = 0; i < touched.length; i++) if (rBed.waterMask[i]) touched[i] = 1;
        const outs = specs.map((sp, i) => {
            const cfg: TemporalConfig = {
                ...DEFAULT_TEMPORAL,
                mode: sp.mode,
                useReactive: sp.useReactive,
            };
            const src = sp.waterMotion === 'surface' ? rSurf.frame : rBed.frame;
            // Discard all water history in this control, even on a calm patch.
            const input = sp.mode === 'reject' ? { ...src, reactive: Float32Array.from(rBed.waterMask) } : src;
            return temps[i]!.step(input, cfg).shown;
        });

        if (evalFrames.has(f)) {
            const truth = renderSupersampledTruth(sc.opaque, sc.water, {
                width: w, height: h, view, sun: E5_SUN,
                water: { ...DEFAULT_WATER, waterMotion: 'bed', refraction: 10, rejectForeground: true },
            }, 4);

            const stoneMask = new Uint8Array(w * h);
            const glintMask = new Uint8Array(w * h);
            const dryBankMask = new Uint8Array(w * h);
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const i = y * w + x;
                    if (truth.waterMask[i] && truth.opaqueTag[i] === TAG_SUBMERGED_STONE) stoneMask[i] = 1;
                    // Specular glint / high-reflection water pixels where reactive is active.
                    if (truth.waterMask[i] && (rBed.frame.reactive?.[i] ?? 0) > 0.30) glintMask[i] = 1;
                    if (!truth.waterMask[i] && (truth.opaqueTag[i] === TAG_BANK || truth.opaqueTag[i] === TAG_FOREGROUND_ROCK)) {
                        // Exclude 2-px shoreline border where RCAS sharpening reads across the bank/water boundary.
                        let nearWater = false;
                        for (let dy = -2; dy <= 2 && !nearWater; dy++) {
                            for (let dx = -2; dx <= 2 && !nearWater; dx++) {
                                const nx = clamp(x + dx, 0, w - 1);
                                const ny = clamp(y + dy, 0, h - 1);
                                if (truth.waterMask[ny * w + nx] || touched[ny * w + nx]) nearWater = true;
                            }
                        }
                        if (!nearWater) dryBankMask[i] = 1;
                    }
                }
            }

            const camOut = outs[0]!;
            for (let i = 0; i < specs.length; i++) {
                const stStone = diffStats(outs[i]!, truth.shown, stoneMask);
                const stGlint = diffStats(outs[i]!, truth.shown, glintMask);
                const stWater = diffStats(outs[i]!, truth.shown, truth.waterMask);
                const stBank = diffStats(outs[i]!, camOut, dryBankMask);
                if (stBank.count < 100 || !stStone.count || !stGlint.count) throw new Error('missing pool control region');
                const acc = stats[i]!;
                acc.stoneMean += stStone.mean;
                acc.stoneP99 += stStone.p99;
                acc.glintMean += stGlint.mean;
                acc.waterMean += stWater.mean;
                acc.waterP99 += stWater.p99;
                acc.bankDiff += stBank.mean;
                acc.count++;
            }
        }
    }

    return specs.map((sp, i) => {
        const a = stats[i]!;
        const c = Math.max(1, a.count);
        return {
            label: sp.label,
            submergedStoneMean: a.stoneMean / c,
            submergedStoneP99: a.stoneP99 / c,
            glintMean: a.glintMean / c,
            waterAllMean: a.waterMean / c,
            waterAllP99: a.waterP99 / c,
            dryBankDiffVsCameraOnly: a.bankDiff / c,
        };
    });
}

/** Runs the complete E5 shallow-pool suite, explicitly recording whether E4 cleared the moving-water gate. */
export function runE5Suite(e4GateCleared: boolean): E5Report {
    const W = 200;
    const H = 120;
    const viewOblique = e5CameraView('ruler-oblique');
    const viewGraze = e5CameraView('bank-graze');

    // 1. Ruler depth & Beer-Lambert absorption verification (flat pool, no refraction).
    const flatScene = buildE5Scene({ variant: 'flat', t: 0, spacing: 0.055 });
    const wCal: WaterSettings = { ...DEFAULT_WATER, refraction: 0, wrongPreHaze: false };
    const flatRes = renderSplats(flatScene.opaque, flatScene.water, {
        width: W, height: H, view: viewOblique, shift: [0, 0], sun: E5_SUN, water: wCal,
    });
    const wrongHazeRes = renderSplats(flatScene.opaque, flatScene.water, {
        width: W, height: H, view: viewOblique, shift: [0, 0], sun: E5_SUN,
        water: { ...wCal, wrongPreHaze: true },
    });
    const wrongExtRes = renderSplats(flatScene.opaque, flatScene.water, {
        width: W, height: H, view: viewOblique, shift: [0, 0], sun: E5_SUN,
        water: { ...wCal, extinction: [wCal.extinction[0] * 1.6, wCal.extinction[1] * 1.6, wCal.extinction[2] * 1.6] },
    });

    const focal = 0.5 * H / Math.tan(viewOblique.fov * 0.5);
    let pixelsTested = 0;
    let maxLinearErr = 0, maxPathErr = 0;
    let sumLinearErr = 0;
    let sumWrongHazeErr = 0;
    let sumWrongExtErr = 0;
    let shallowRed = 0, shallowBlue = 0, shallowCount = 0;
    let deepRed = 0, deepBlue = 0, deepCount = 0;

    for (let y = 0; y < H; y++) {
        const dy = (0.5 * H - y - 0.5) / focal;
        for (let x = 0; x < W; x++) {
            const slot = y * W + x;
            if (!flatRes.waterMask[slot] || flatRes.opaqueTag[slot] !== TAG_RULER) continue;
            const dx = (x + 0.5 - 0.5 * W) / focal;
            const ray = norm3([
                viewOblique.ahead[0] + viewOblique.right[0] * dx + viewOblique.up[0] * dy,
                viewOblique.ahead[1] + viewOblique.right[1] * dx + viewOblique.up[1] * dy,
                viewOblique.ahead[2] + viewOblique.right[2] * dx + viewOblique.up[2] * dy,
            ]);
            // Intersect the two known planes independently of the rasteriser.
            // At the ruler y + 0.26 * (z + 0.95) = 0.008. At the surface y = 0.
            const eye = viewOblique.eye;
            const airDist = -eye[1] / ray[1];
            const pathLen = (0.008 - eye[1] - 0.26 * (eye[2] + 0.95)) / (ray[1] + 0.26 * ray[2]) - airDist;
            const measured = (flatRes.opaqueZ[slot]! - flatRes.waterZ[slot]!) * flatRes.rayLen[slot]!;
            maxPathErr = Math.max(maxPathErr, Math.abs(measured - pathLen));
            const bedLin: Vec3 = [
                flatRes.opaqueLinear[slot * 3]!,
                flatRes.opaqueLinear[slot * 3 + 1]!,
                flatRes.opaqueLinear[slot * 3 + 2]!,
            ];
            const exp = expectedWaterRadiance(bedLin, pathLen, airDist, [0, 1, 0], ray, E5_SUN, 0.04, wCal);

            const pic = flatRes.frame.picture;
            const err = (
                Math.abs(pic[slot * 4]! - exp[0])
                + Math.abs(pic[slot * 4 + 1]! - exp[1])
                + Math.abs(pic[slot * 4 + 2]! - exp[2])
            ) / 3;
            const errHaze = (
                Math.abs(wrongHazeRes.frame.picture[slot * 4]! - exp[0])
                + Math.abs(wrongHazeRes.frame.picture[slot * 4 + 1]! - exp[1])
                + Math.abs(wrongHazeRes.frame.picture[slot * 4 + 2]! - exp[2])
            ) / 3;
            const errExt = (
                Math.abs(wrongExtRes.frame.picture[slot * 4]! - exp[0])
                + Math.abs(wrongExtRes.frame.picture[slot * 4 + 1]! - exp[1])
                + Math.abs(wrongExtRes.frame.picture[slot * 4 + 2]! - exp[2])
            ) / 3;

            maxLinearErr = Math.max(maxLinearErr, err);
            sumLinearErr += err;
            sumWrongHazeErr += errHaze;
            sumWrongExtErr += errExt;
            pixelsTested++;

            // Track chromatic absorption on bright white ruler bands: shallow (<0.45 m) vs deep (>1.1 m).
            const bedLum = (bedLin[0] + bedLin[1] + bedLin[2]) / 3;
            if (bedLum > 0.5) {
                if (pathLen > 0.12 && pathLen < 0.45) {
                    shallowRed += pic[slot * 4]!;
                    shallowBlue += pic[slot * 4 + 2]!;
                    shallowCount++;
                } else if (pathLen > 1.1) {
                    deepRed += pic[slot * 4]!;
                    deepBlue += pic[slot * 4 + 2]!;
                    deepCount++;
                }
            }
        }
    }

    const rulerOptical: RulerOpticalCheck = {
        pixelsTested,
        maxLinearErr,
        meanLinearErr: sumLinearErr / Math.max(1, pixelsTested),
        wrongPreHazeMeanErr: sumWrongHazeErr / Math.max(1, pixelsTested),
        wrongExtinctionMeanErr: sumWrongExtErr / Math.max(1, pixelsTested),
        shallowRedBlueRatio: shallowCount > 0 ? shallowRed / Math.max(shallowBlue, 1e-6) : 0,
        deepRedBlueRatio: deepCount > 0 ? deepRed / Math.max(deepBlue, 1e-6) : 0,
    };

    // 2. Depth ordering & foreground-rock refraction rejection (plus unguarded negative control).
    const dispScene = buildE5Scene({ variant: 'displaced', t: 0.45, spacing: 0.055 });
    const refrGuarded = renderSplats(dispScene.opaque, dispScene.water, {
        width: W, height: H, view: viewGraze, shift: [0, 0], sun: E5_SUN,
        water: { ...DEFAULT_WATER, refraction: 32, rejectForeground: true },
    });
    const refrUnguarded = renderSplats(dispScene.opaque, dispScene.water, {
        width: W, height: H, view: viewGraze, shift: [0, 0], sun: E5_SUN,
        water: { ...DEFAULT_WATER, refraction: 32, rejectForeground: false },
    });

    let rockOverwrittenPx = 0;
    const leakMask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
        if (refrGuarded.opaqueTag[i] === TAG_FOREGROUND_ROCK
            && refrGuarded.opaqueZ[i]! < refrGuarded.waterZ[i]!
            && refrGuarded.waterMask[i]) {
            rockOverwrittenPx++;
        }
        if (refrGuarded.waterMask[i]) {
            const pG = refrGuarded.frame.picture;
            const pU = refrUnguarded.frame.picture;
            const d = Math.abs(pG[i * 4]! - pU[i * 4]!) + Math.abs(pG[i * 4 + 1]! - pU[i * 4 + 1]!) + Math.abs(pG[i * 4 + 2]! - pU[i * 4 + 2]!);
            if (d > 0.02) leakMask[i] = 1;
        }
    }
    const gToned = new Float32Array(W * H * 3);
    const uToned = new Float32Array(W * H * 3);
    for (let i = 0; i < W * H; i++) {
        for (let c = 0; c < 3; c++) {
            gToned[i * 3 + c] = clamp(refrGuarded.frame.picture[i * 4 + c]! * 255, 0, 255);
            uToned[i * 3 + c] = clamp(refrUnguarded.frame.picture[i * 4 + c]! * 255, 0, 255);
        }
    }
    const unguardedEdgeErr = diffStats(gToned, uToned, leakMask).mean;

    // 3. Terrain gap preservation check: water over an intentional bed hole must expose magenta, never hide it.
    const gapScene = buildE5Scene({ variant: 'displaced', t: 0.45, spacing: 0.055, injectGap: true });
    const gapRes = renderSplats(gapScene.opaque, gapScene.water, {
        width: W, height: H, view: viewOblique, shift: [0, 0], sun: E5_SUN,
        water: { ...DEFAULT_WATER, exposeGaps: true },
    });
    const intact = renderSplats(dispScene.opaque, dispScene.water, {
        width: W, height: H, view: viewOblique, shift: [0, 0], sun: E5_SUN,
        water: { ...DEFAULT_WATER, exposeGaps: true },
    });
    let exposedMagentaPx = 0;
    for (let i = 0; i < W * H; i++) {
        if (gapRes.waterMask[i]
            && gapRes.frame.picture[i * 4]! > 1.5
            && gapRes.frame.picture[i * 4 + 1]! < 0.05
            && gapRes.frame.picture[i * 4 + 2]! > 1.5) {
            exposedMagentaPx++;
        }
    }

    // 4. Wave variant comparison: flat vs normal-only vs displaced.
    const flatGraze = renderSplats(flatScene.opaque, flatScene.water, {
        width: W, height: H, view: viewGraze, shift: [0, 0], sun: E5_SUN,
        water: { ...DEFAULT_WATER, refraction: 0 },
    });
    const flatGrazeRgb = new Float32Array(W * H * 3);
    for (let i = 0; i < W * H; i++) {
        for (let c = 0; c < 3; c++) flatGrazeRgb[i * 3 + c] = clamp(flatGraze.frame.picture[i * 4 + c]! * 255, 0, 255);
    }

    const variants: VariantCompareRow[] = [];
    for (const variant of ['flat', 'normal-only', 'displaced'] as const) {
        const wl = measureWaterline(variant, W, H);
        let minPath = Infinity;
        let maxPath = -Infinity;
        let sumPath = 0;
        let pathSamples = 0;
        for (const t of [0.0, 0.55, 1.1, 1.65]) {
            const sc = buildE5Scene({ variant, t, spacing: 0.058 });
            const r = renderSplats(sc.opaque, sc.water, {
                width: W, height: H, view: viewOblique, shift: [0, 0], sun: E5_SUN,
                water: { ...DEFAULT_WATER, refraction: 0 },
            });
            let pSum = 0, pCnt = 0;
            for (let i = 0; i < W * H; i++) {
                if (r.waterMask[i] && r.opaqueTag[i] === TAG_RULER) {
                    pSum += (r.opaqueZ[i]! - r.waterZ[i]!) * r.rayLen[i]!;
                    pCnt++;
                }
            }
            const meanP = pSum / Math.max(1, pCnt);
            if (meanP < minPath) minPath = meanP;
            if (meanP > maxPath) maxPath = meanP;
            sumPath += meanP;
            pathSamples++;
        }
        const scGraze = buildE5Scene({ variant, t: 0.45, spacing: 0.055 });
        const rGraze = renderSplats(scGraze.opaque, scGraze.water, {
            width: W, height: H, view: viewGraze, shift: [0, 0], sun: E5_SUN,
            water: { ...DEFAULT_WATER, refraction: 0 },
        });
        const grazeRgb = new Float32Array(W * H * 3);
        for (let i = 0; i < W * H; i++) {
            for (let c = 0; c < 3; c++) grazeRgb[i * 3 + c] = clamp(rGraze.frame.picture[i * 4 + c]! * 255, 0, 255);
        }
        variants.push({
            variant,
            waterlineTravelPx: wl.travel,
            waterlineMinRow: wl.minRow,
            waterlineMaxRow: wl.maxRow,
            meanPathLenRuler: sumPath / Math.max(1, pathSamples),
            pathLenDeltaCrestTrough: maxPath - minPath,
            grazingDiffVsFlat: diffStats(grazeRgb, flatGrazeRgb, flatGraze.waterMask).mean,
        });
    }

    // 5. Unresolved wave slope-to-roughness filtering across distance (splat spacing 0.05 m vs 0.45 m).
    const nearSample = evalWave(0.3, 0.4, 0.5, 'displaced', 0.05);
    const farSample = evalWave(0.3, 0.4, 0.5, 'displaced', 0.45);
    const slopeFilterCheck = {
        nearRoughness: nearSample.roughness,
        farRoughness: farSample.roughness,
        nearUnresolvedVar: nearSample.unresolvedSlopeVar,
        farUnresolvedVar: farSample.unresolvedSlopeVar,
    };

    // 6. Moving-water temporal stability (GATED on E4!).
    const temporalDisplaced = runWaterTemporal('displaced', W, H);
    const temporalNormalOnly = runWaterTemporal('normal-only', W, H);

    const checks: E5CheckOutcome[] = [];
    const add = (name: string, pass: boolean, detail: string): void => { checks.push({ name, pass, detail }); };

    add(
        'E4 moving-splat gate cleared before evaluating moving water',
        e4GateCleared,
        e4GateCleared ? 'E4 passed all opaque motion and negative-control gates' : 'BLOCKED: E4 failed; moving water not cleared',
    );

    add(
        'Submerged ruler Beer-Lambert optical thickness matches closed-form linear-light truth',
        maxPathErr < 0.00001 && rulerOptical.pixelsTested > 200
            && rulerOptical.maxLinearErr < 1e-4
            && rulerOptical.deepRedBlueRatio < rulerOptical.shallowRedBlueRatio * 0.72,
        `${rulerOptical.pixelsTested} ruler px, max path error ${maxPathErr.toExponential(2)} m, max linear err ${rulerOptical.maxLinearErr.toExponential(2)}; `
            + `R/B ratio drops from ${rulerOptical.shallowRedBlueRatio.toFixed(3)} (shallow) to ${rulerOptical.deepRedBlueRatio.toFixed(3)} (deep)`,
    );

    add(
        'Negative controls: wrong pre-water haze and wrong extinction both break ruler calibration',
        rulerOptical.wrongPreHazeMeanErr > 0.002
            && rulerOptical.wrongExtinctionMeanErr > 0.015,
        `wrong pre-water haze err ${rulerOptical.wrongPreHazeMeanErr.toFixed(4)}, `
            + `1.6x extinction err ${rulerOptical.wrongExtinctionMeanErr.toFixed(4)} vs clean ${rulerOptical.meanLinearErr.toExponential(2)}`,
    );

    add(
        'Depth ordering and foreground-rock refraction rejection (unguarded negative control leaks)',
        rockOverwrittenPx === 0
            && refrGuarded.foregroundLeaked === 0
            && refrGuarded.foregroundRejected > 0
            && refrUnguarded.foregroundLeaked > 0
            && unguardedEdgeErr > 10,
        `rock overwritten ${rockOverwrittenPx} px; guarded leaked ${refrGuarded.foregroundLeaked} (rejected ${refrGuarded.foregroundRejected}); `
            + `unguarded leaked ${refrUnguarded.foregroundLeaked} px (edge error ${unguardedEdgeErr.toFixed(1)} of 255)`,
    );

    add(
        'Genuine terrain gap beneath shallow pool is exposed, never silently masked by water',
        intact.waterOverGap === 0 && refrGuarded.waterOverGap === 0 && flatRes.waterOverGap === 0
            && gapRes.waterOverGap > 0 && exposedMagentaPx === gapRes.waterOverGap,
        `${intact.waterOverGap} intact, ${refrGuarded.waterOverGap} grazing, ${gapRes.waterOverGap} missing-bed water px, ${exposedMagentaPx} exposed as diagnostic magenta`,
    );

    const vFlat = variants[0]!;
    const vNorm = variants[1]!;
    const vDisp = variants[2]!;
    add(
        'Wave variants separated: only displaced waves move the bank waterline and vary ruler path length',
        vFlat.waterlineTravelPx === 0
            && vNorm.waterlineTravelPx === 0
            && vDisp.waterlineTravelPx >= 1.0
            && vDisp.pathLenDeltaCrestTrough > 0.015
            && vNorm.grazingDiffVsFlat > 2,
        `waterline travel: flat ${vFlat.waterlineTravelPx.toFixed(2)} px, normal-only ${vNorm.waterlineTravelPx.toFixed(2)} px, `
            + `displaced ${vDisp.waterlineTravelPx.toFixed(2)} px; ruler path delta ${(vDisp.pathLenDeltaCrestTrough * 100).toFixed(1)} cm`,
    );

    add(
        'Unresolved short waves fold slope variance into roughness at coarse spacing',
        slopeFilterCheck.farRoughness > slopeFilterCheck.nearRoughness + 0.08
            && slopeFilterCheck.farUnresolvedVar > slopeFilterCheck.nearUnresolvedVar * 5,
        `roughness near ${slopeFilterCheck.nearRoughness.toFixed(3)} -> far ${slopeFilterCheck.farRoughness.toFixed(3)} `
            + `(unresolved slope var ${slopeFilterCheck.nearUnresolvedVar.toExponential(2)} -> ${slopeFilterCheck.farUnresolvedVar.toExponential(2)})`,
    );

    // Check temporal water evidence: interior dry bank stays untouched (< 1e-4 diff vs camera-only),
    // surface-motion-only smears stationary submerged stones (> 15% worse than bed-depth reprojection),
    // and reactive+bed avoids stone smear while beating full water-history rejection over the whole pool.
    const tdSurf = temporalDisplaced[1]!;
    const tdReact = temporalDisplaced[2]!;
    const tdRej = temporalDisplaced[3]!;
    const tdCam = temporalDisplaced[0]!;
    add(
        'Displaced water temporal: surface-motion smears submerged stones; reactive+bed avoids smear, beats full reject overall, and leaves dry bank untouched',
        tdReact.dryBankDiffVsCameraOnly < 1e-4
            && tdRej.dryBankDiffVsCameraOnly < 1e-4
            && tdSurf.submergedStoneMean > tdCam.submergedStoneMean * 1.15
            && tdReact.submergedStoneMean < tdSurf.submergedStoneMean * 0.85
            && tdReact.waterAllMean < tdRej.waterAllMean,
        `submerged stone mean: surface-motion ${tdSurf.submergedStoneMean.toFixed(2)} (smear!) vs `
            + `reactive+bed ${tdReact.submergedStoneMean.toFixed(2)}, cam-only ${tdCam.submergedStoneMean.toFixed(2)}, reject ${tdRej.submergedStoneMean.toFixed(2)}; `
            + `water-all mean: reactive+bed ${tdReact.waterAllMean.toFixed(2)} vs reject ${tdRej.waterAllMean.toFixed(2)}; `
            + `dry bank diff ${tdReact.dryBankDiffVsCameraOnly.toExponential(1)} vs reject ${tdRej.dryBankDiffVsCameraOnly.toExponential(1)}`,
    );

    const allPassed = checks.every((c) => c.pass);
    return {
        e4GateCleared,
        rulerOptical,
        refractionCheck: {
            guardedLeaked: refrGuarded.foregroundLeaked,
            guardedRejected: refrGuarded.foregroundRejected,
            unguardedLeaked: refrUnguarded.foregroundLeaked,
            unguardedEdgeErr,
            rockOverwrittenPx,
        },
        gapCheck: {
            waterOverGapPx: gapRes.waterOverGap,
            exposedMagentaPx,
        },
        variants,
        slopeFilterCheck,
        temporalDisplaced,
        temporalNormalOnly,
        checks,
        allPassed,
    };
}
