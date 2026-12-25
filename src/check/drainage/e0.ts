/**
 * WHY: E0 of the report, "try to disprove the need for a graph". Tuning sites choose each candidate's parameters;
 * they are frozen and written down before any held-out site is scored; then every held-out site is scored on its
 * own, against three routings of its stored surface, at the same damp area for every map, beside two controls that
 * keep the coverage and lose the place. The decision follows section 6, step 5, of the report, with its proposed
 * gates. No pixel is pooled across sites into a confidence claim; observers decide what numbers cannot (blind.ts).
 */
import { census, digestText, type Grid } from './grid.ts';
import { type GraphParams, type HollowParams, type Map_, type SlopeParams, hollows, percentile, shuffled, slid, slopeArid, wet, withGraph } from './predict.ts';
import { type Reference, reference } from './route.ts';
import { type Paths, type Window, agreement, atSupport, continuity, divideCrossings, junctions, scoredMask, supportsFor, uphill, widening } from './score.ts';
import { median } from './stats.ts';

/** Written down before any held-out site is seen. The gates are the report's proposals, not measured truths. */
export const PROTOCOL = {
    wetShare: 0.10,             // every map damp over the same share of the scored columns
    trunkShare: 0.01,           // a trunk drains at least this share of the scored columns
    largeBasin: 0.02,           // basins that count for divide crossings
    gapColumns: 5,              // a dry gap on a trunk longer than this many columns breaks it
    smallSupport: 100,          // metres: "local scores may reach rho 0.6 at 100 m"
    gates: {
        rho: 0.6,               // the large-scale gate, for local and for graph
        fallsBelow: 0.4,        // the prediction for local at the largest support
        connected: 0.6,         // share of trunk length damp from head to outlet
        overControls: 0.3,      // and this much better than the better control
        referencesAgree: 0.8,   // rho between routings below this: inconclusive there
        uphill: 0.05,           // share of coarse trunk reaches that climb on the fine surface
        majority: 2 / 3,        // of held-out sites, for "improves"
    },
} as const;

export interface Site { name: string; kind: string; role: 'tuning' | 'held-out'; grid: Grid }
export interface Frozen { slope: SlopeParams; hollow: HollowParams; graph: GraphParams; tunedOn: string[]; digest: string }

export interface Scored {
    name: string;
    windows: Window[];
    vsOther: { flat: number; mfd: number };     // rho at the largest support against the other routings
    paths: Paths;
    /** Damp patches over divides; `excess` is beyond what the reference's own channel map at the same area shows,
     * since head-to-head channels at a pass touch in any map. */
    divides: { crossings: number; basins: number; excess: number };
    junctions: { found: number; of: number; highest: number };
    widening: { rho: number; cells: number };
    uphill?: { reaches: number; uphill: number };
    order?: { same: boolean; rejected: number };
}

export interface SiteResult {
    site: string; kind: string; role: string; spacing: number; columns: number;
    census: ReturnType<typeof census>;
    scored: number; unknownInflow: number;
    references: { agreement: ReturnType<typeof agreement>; stuck: { eps: number; flat: number }; basins: number; basinArea: number; roofFlowMax: number };
    largest: number;
    maps: Scored[];
}

function referenceFor(g: Grid): Reference {
    return reference(g, { basinDepth: Math.max(0.5, 0.5 * g.spacing), basinArea: 25 * g.spacing * g.spacing, sinks: false });
}

function scoreMap(g: Grid, ref: Reference, m: Map_, supports: number[], extra: Partial<Scored> = {}): Scored {
    const mask = scoredMask(g, ref.eps);
    const own = wet(g, { name: 'reference', score: Float64Array.from(ref.eps.area, (a) => Math.log10(a)) }, PROTOCOL.wetShare);
    const ownCrossings = divideCrossings(g, ref.dirEps, ref.eps.order, ref.eps, mask, own, PROTOCOL.largeBasin).crossings;
    const divides = divideCrossings(g, ref.dirEps, ref.eps.order, ref.eps, mask, wet(g, m, PROTOCOL.wetShare), PROTOCOL.largeBasin);
    let scored = 0;
    for (let i = 0; i < mask.length; i++) scored += mask[i]!;
    const cellArea = g.spacing * g.spacing;
    const damp = wet(g, m, PROTOCOL.wetShare);
    const largest = supports.at(-1)!;
    return {
        name: m.name,
        windows: supports.map((s) => atSupport(g, m.score, ref.eps, mask, s)),
        vsOther: { flat: atSupport(g, m.score, ref.flat, mask, largest).rho, mfd: atSupport(g, m.score, ref.mfd, mask, largest).rho },
        paths: continuity(g, ref.dirEps, ref.eps, mask, damp, PROTOCOL.trunkShare * scored * cellArea, PROTOCOL.gapColumns * g.spacing),
        divides: { ...divides, excess: divides.crossings - ownCrossings },
        junctions: junctions(g, ref.dirEps, ref.eps, mask, damp, PROTOCOL.trunkShare * scored * cellArea / 8),
        widening: widening(g, ref.dirEps, ref.eps, mask, damp, 5 * g.spacing),
        ...extra,
    };
}

/** The candidates with given parameters, and the graph's own checks. */
function candidates(g: Grid, p: Omit<Frozen, 'tunedOn' | 'digest'>): { maps: Map_[]; graph: ReturnType<typeof withGraph> } {
    const local = slopeArid(g, p.slope);
    const hollow = hollows(g, p.hollow);
    const graph = withGraph(g, hollow, p.graph);
    return { maps: [local, hollow, graph.map], graph };
}

export function evaluate(site: Site, p: Omit<Frozen, 'tunedOn' | 'digest'>, oracle = false): SiteResult {
    const g = site.grid;
    const ref = referenceFor(g);
    const supports = supportsFor(g);
    const mask = scoredMask(g, ref.eps);
    let scored = 0, unknown = 0, roofFlow = 0;
    for (let i = 0; i < mask.length; i++) {
        scored += mask[i]!;
        if (g.kind[i] === 1 && ref.eps.unknown[i]! > 0) unknown++;
        if (g.kind[i] === 2) roofFlow = Math.max(roofFlow, ref.eps.area[i]!);
    }
    const { maps, graph } = candidates(g, p);
    const out: Scored[] = maps.map((m) => scoreMap(g, ref, m, supports, m === graph.map ? {
        uphill: uphill(g, ref.filled, graph.coarseCells, graph.coarseNx, graph.coarseNy, p.graph.coarser, p.graph.trunkCells, (c) => graph.coarseDir[c]!),
        order: { same: graph.digests[0] === graph.digests[1], rejected: graph.rejected },
    } : {}));
    const best = maps[1]!;
    out.push(scoreMap(g, ref, shuffled(g, best, 1234), supports), scoreMap(g, ref, slid(g, best), supports));
    // Only to show that the scoring can pass: the area of the other D8 rule. Never a candidate.
    if (oracle) out.push(scoreMap(g, ref, { name: 'oracle (D8 area, other flat rule)', score: percentile(Float64Array.from(ref.flat.area, (a) => Math.log10(a))) }, supports));
    return {
        site: site.name, kind: site.kind, role: site.role, spacing: g.spacing, columns: g.nx * g.ny, census: census(g),
        scored, unknownInflow: unknown,
        references: {
            agreement: agreement(g, ref, supports), stuck: ref.stuck,
            basins: ref.basins.filter((b) => b.genuine).length, basinArea: ref.basins.filter((b) => b.genuine).reduce((s, b) => s + b.area, 0),
            roofFlowMax: roofFlow,
        },
        largest: supports.at(-1) ?? NaN,
        maps: out,
    };
}

/** The objective on tuning sites: median over sites of the mean of rho at the largest support and trunk continuity. */
function objective(results: Scored[][]): number {
    return median(results.map((r) => { const s = r[0]!; return 0.5 * ((s.windows.at(-1)?.rho ?? NaN) + s.paths.connected); }));
}

export function tune(sites: Site[]): Frozen {
    const tuning = sites.filter((s) => s.role === 'tuning');
    if (tuning.length === 0) throw new Error('no tuning sites');
    const pre = tuning.map((s) => ({ s, ref: referenceFor(s.grid), supports: supportsFor(s.grid) }));
    const scoreAll = (make: (g: Grid) => Map_): number => objective(pre.map(({ s, ref, supports }) => [scoreMap(s.grid, ref, make(s.grid), supports)]));
    let slope: SlopeParams = { steepest: 0.3, power: 1 }, bestS = -Infinity;
    for (const steepest of [0.1, 0.3, 1.0]) for (const power of [1, 2]) {
        const v = scoreAll((g) => slopeArid(g, { steepest, power }));
        if (v > bestS) { bestS = v; slope = { steepest, power }; }
    }
    let hollow: HollowParams = { radii: [2, 4, 8], tilt: 0 }, bestH = -Infinity;
    for (const cols of [[2, 4, 8], [2, 4, 8, 16, 32], [8, 32, 128]]) for (const tilt of [0, 1]) {
        const v = scoreAll((g) => hollows(g, { radii: cols.map((c) => c * g.spacing), tilt }));
        if (v > bestH) { bestH = v; hollow = { radii: cols, tilt }; }
    }
    // Radii are kept in columns and turned into metres for each site.
    let graph: GraphParams = { coarser: 8, tile: 32, weight: 0.5, trunkCells: 16, spread: 1 }, bestG = -Infinity;
    for (const coarser of [4, 8]) for (const weight of [0.3, 0.6]) for (const trunkCells of [16, 64]) {
        const p: GraphParams = { coarser, tile: 32, weight, trunkCells, spread: 1 };
        const v = scoreAll((g) => withGraph(g, hollows(g, { radii: hollow.radii.map((c) => c * g.spacing), tilt: hollow.tilt }), p).map);
        if (v > bestG) { bestG = v; graph = p; }
    }
    const frozen = { slope, hollow, graph, tunedOn: tuning.map((s) => s.name) };
    return { ...frozen, digest: digestText(JSON.stringify(frozen)) };
}

/** The frozen parameters in metres for one site (radii are kept in columns). */
export function forSite(f: Frozen, g: Grid): Omit<Frozen, 'tunedOn' | 'digest'> {
    return { slope: f.slope, hollow: { radii: f.hollow.radii.map((c) => c * g.spacing), tilt: f.hollow.tilt }, graph: f.graph };
}

export type Decision = 'discard the graph' | 'advance the graph, pending observers' | 'both weak: inspect bed geometry and reference sensitivity' | 'inconclusive: the routings disagree' | 'mixed: no rule of step 5 applies';

export interface Verdict { decision: Decision; reasons: string[]; perSite: Record<string, Record<string, number | boolean | string>> }

/** Section 6, step 5, as written, on held-out sites only. */
export function decide(results: SiteResult[]): Verdict {
    const held = results.filter((r) => r.role === 'held-out');
    const g = PROTOCOL.gates;
    const reasons: string[] = [];
    const perSite: Verdict['perSite'] = {};
    if (held.length === 0) return { decision: 'mixed: no rule of step 5 applies', reasons: ['no held-out site'], perSite };
    let disagree = 0, localPasses = 0, graphBetter = 0, orderBroken = 0, uphillBad = 0, bothWeak = 0;
    for (const r of held) {
        const at = (name: string): Scored => r.maps.find((m) => m.name === name)!;
        const local = [at('slope and dryness'), at('hollows')].sort((a, b) => (b.windows.at(-1)?.rho ?? -2) - (a.windows.at(-1)?.rho ?? -2))[0]!;
        const graph = at('hollows and coarse graph');
        const controls = Math.max(at('shuffled').paths.connected, at('slid').paths.connected);
        // The two D8 rules differ only on flats: if they disagree, flats decide the answer. And a verdict that changes
        // with the routing (either D8 rule or multiple flow) is no verdict.
        const agree = r.references.agreement.at(-1);
        const agreeMin = agree?.epsFlat ?? NaN;
        const rhoL = local.windows.at(-1)?.rho ?? NaN, rhoG = graph.windows.at(-1)?.rho ?? NaN;
        const verdicts = [[rhoL, rhoG], [local.vsOther.flat, graph.vsOther.flat], [local.vsOther.mfd, graph.vsOther.mfd]]
            .map(([l, gr]) => `${l! >= g.rho}${gr! >= g.rho}${gr! > l!}`);
        const flips = new Set(verdicts).size > 1;
        const refsOk = Number.isFinite(agreeMin) && agreeMin >= g.referencesAgree && !flips;
        const localOk = rhoL >= g.rho && local.paths.connected >= g.connected && local.paths.connected >= controls + g.overControls;
        const graphImproves = rhoG > rhoL && graph.paths.connected > local.paths.connected;
        const graphRhoOk = rhoG >= g.rho;
        const up = graph.uphill ? graph.uphill.uphill / Math.max(1, graph.uphill.reaches) : NaN;
        if (!refsOk) disagree++;
        if (localOk) localPasses++;
        if (graphImproves) graphBetter++;
        if (!graph.order?.same) orderBroken++;
        if (!(up <= g.uphill)) uphillBad++;
        if (!localOk && !graphRhoOk) bothWeak++;
        perSite[r.site] = {
            kind: r.kind, support: r.largest, referencesAgree: agreeMin, verdictFlipsWithRouting: flips, bestLocal: local.name, rhoLocal: rhoL, rhoGraph: rhoG,
            connectedLocal: local.paths.connected, connectedGraph: graph.paths.connected, connectedControls: controls,
            localPassesGate: localOk, graphImproves, uphillShare: up, orderSame: graph.order?.same ?? false,
            falseDivideCrossingsLocal: local.divides.excess, falseDivideCrossingsGraph: graph.divides.excess,
        };
    }
    const n = held.length;
    if (disagree > n / 3) { reasons.push(`the routings disagree, or the verdict changes with the routing, on ${disagree} of ${n} held-out sites`); return { decision: 'inconclusive: the routings disagree', reasons, perSite }; }
    if (localPasses === n) { reasons.push(`local alone reaches the large-scale gate and agrees on outlet connectivity on all ${n} held-out sites`); return { decision: 'discard the graph', reasons, perSite }; }
    if (graphBetter >= g.majority * n && orderBroken === 0 && uphillBad === 0) {
        reasons.push(`the graph improves rank and continuity on ${graphBetter} of ${n} held-out sites, survives the swapped build order everywhere, and no site has over ${g.uphill * 100} % of its reaches uphill`);
        reasons.push('observers must still trace routes better at equal contrast (blind pack)');
        return { decision: 'advance the graph, pending observers', reasons, perSite };
    }
    if (bothWeak >= g.majority * n) { reasons.push(`neither local nor graph reaches rho ${g.rho} on ${bothWeak} of ${n} held-out sites`); return { decision: 'both weak: inspect bed geometry and reference sensitivity', reasons, perSite }; }
    reasons.push(`local passes on ${localPasses}, graph better on ${graphBetter}, build order broken on ${orderBroken}, uphill on ${uphillBad}, of ${n}`);
    return { decision: 'mixed: no rule of step 5 applies', reasons, perSite };
}
