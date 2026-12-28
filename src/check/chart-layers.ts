/**
 * WHY: a chart that is drawn anew goes into a layer nothing shows, and comes in while the one before it goes out. One layer given away too soon is a shadow of somewhere else, for a few frames, somewhere in
 * the picture. So here the charts are planned in earnest for a card that only pretends to draw, and what lies in each layer is followed: whatever a shader would look up must be what was drawn for it.
 */
import type { Vec3 } from '../camera.ts';
import { Charts, type ChartPrograms } from '../gpu/charts.ts';
import type { Gpu } from '../gpu/device.ts';
import { constant, structLayout, wordsOf } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';
import { RADIUS } from '../world/ground.ts';
import type { Scene } from '../scene/scene.ts';
import { Day } from '../world/day.ts';
import { dot, gap, unit } from '../vectors.ts';
import type { Check } from './hands.ts';
import { must } from './tools.ts';


const text = shaderText('chart'), AT = wordsOf(structLayout(text, 'Chart')) as Record<string, number>, WORDS = structLayout(text, 'Chart').size / 4;
const SUN = constant(text, 'SUN_CHARTS'), ALL = constant(text, 'ALL_CHARTS');
const NOT_DUE = 0xffffffff;

/**
 * Where the eye and the sun are in each frame, and how high over the ground; `hurry` as in charts.ts. `leaps`: the eye has been put there, and `sudden`: the sun has.
 */
export interface Step { readonly eye: Vec3; readonly sun: Vec3; readonly deep: number; readonly forecast?: Vec3 | null; readonly hurry?: number; readonly leaps?: boolean; readonly sudden?: boolean; readonly still?: boolean; readonly dark?: boolean; readonly snow?: number }
type Way = readonly [name: string, frames: number, at: (i: number) => Step];

const PLACE = unit([0.3, 0.7, -0.6]), AHEAD = unit([-0.7, 0.3, 0]);
/** So many metres up and so many ahead of a place; the sun so far round from a morning. */
const step = (up: number, ahead: number, turned: number, more: Partial<Step> = {}): Step => {
    const a = ahead / RADIUS, r = RADIUS + up;
    return { eye: [0, 1, 2].map((j) => r * (PLACE[j]! * Math.cos(a) + AHEAD[j]! * Math.sin(a))) as unknown as Vec3, sun: unit([Math.cos(0.4 + turned), 0.8, -Math.sin(0.4 + turned)]), deep: up, ...more };
};
const WAYS: readonly Way[] = [
    ['on foot, on a day that runs', 900, (i) => step(2, 0.04 * i, 7e-5 * i)],
    // Beside a slope the nearest ground is much nearer than the ground below.
    ['low and fast', 900, (i) => { const up = 60 + 40 * Math.sin(i / 50); return step(up, 7 * i, 7e-5 * i, { deep: i % 37 < 12 ? 0.6 * up : up }); }],
    ['a kilometre a second, above the valley', 600, (i) => step(25 + 10 * Math.sin(i / 20), 17 * i, 7e-5 * i)],
    ['down from orbit', 700, (i) => step(2 + 3e6 * Math.exp(-i / 45), 5e5 * Math.exp(-i / 45), 0)],
    // As with the wheel held: straight back along a gaze that slopes down, in nine seconds.
    ['up into orbit', 700, (i) => step(Math.min(9e6, 2 * Math.exp(i / 40)), Math.min(9e6, 2 * Math.exp(i / 40)), 0)],
    ['up into orbit, on a day that runs', 700, (i) => step(Math.min(9e6, 2 * Math.exp(i / 40)), Math.min(9e6, 2 * Math.exp(i / 40)), 7e-5 * i)],
    // Which charts come in the same frame hangs on when it begins.
    ['the same climb, begun half a second later', 700, (i) => { const far = Math.min(9e6, 2 * Math.exp(Math.max(0, i - 28) / 40)); return step(far, far, 7e-5 * i); }],
    ['straight up, slower', 1400, (i) => step(Math.min(9e6, 2 * Math.exp(i / 80)), 0, 7e-5 * i)],
    ['with the sun dragged', 500, (i) => step(30, 0.5 * i, i < 250 ? 0.004 * i : 1, { sudden: i === 250 })],
    // When it stands still again all are due at once.
    ['the same, begun a little later', 400, (i) => step(30, 0.5 * i, 0.004 * Math.max(0, Math.min(250, i - 4)))],
    // The hand takes hold of it, a quarter of a degree a frame, and everything there is stands ready.
    ['on foot, with the sun dragged from rest', 220, (i) => step(1.7, 0, 0.004 * Math.max(0, i - 60))],
    ['in leaps', 540, (i) => step(i % 180 < 90 ? 5 : 900, 4000 * Math.floor(i / 90), 0, { leaps: i % 90 === 0 })],
    ['all drawn anew', 300, (i) => step(20, 0.3 * i, 0, { hurry: i % 100 < 8 ? 99 : 0 })],
];

/** And where land stands beside the eye, higher than it or far below: close to a stone, over the brink of a cliff, up along a wall, out over an edge. */
const BESIDE: readonly Way[] = [
    ['close to a stone', 120, () => step(1.7, 0, 0, { deep: 0.8 })],
    ['as high over a cliff as it is far off', 120, () => step(143, 0, 0)],
    ['up along a wall', 900, (i) => step(20 + i / 3, 0, 0, { deep: 20 })],
    ['fast up along a wall', 900, (i) => step(20 + i / 0.3, 0, 0, { deep: 20 })],
    ['out over an edge', 400, (i) => step(500, 3 * i, 0, { deep: i < 200 ? 5 : Math.min(300, 5 + 6 * (i - 200)) })],
];

/** Frames after a leap in which nothing counts as a step: the whole picture is another one. */
const ANOTHER = 3;
/** Frames in which the ground of a place comes, coarse at first, and so many after a leap no chart may show it any more as it was in the first so many. */
const COMES = 60, BY_THEN = 48, COARSE = 20;
/** On foot after something that is no speed, in frame `HERE`: put there from so many metres off or from orbit, or from where an eye is that nobody has put anywhere yet; or at rest, and ground turns out to be close by.
 * And how many frames later the smallest chart must be the right one, for good. */
const HERE = 90, ALL_AT_ONCE: readonly (readonly [...Way, late: number])[] = [
    ...[100, 4000, 1e5, 5e6].map((far) => [`${far / 1000} km on`, 2 * HERE, (i: number) => step(1.7, i < HERE ? 0 : far, 0, { leaps: i === HERE }), 3] as const),
    ['from orbit, how deep the ground lies known 8 frames later', 2 * HERE, (i) => (i < HERE ? step(1.2e7, 0, 0) : step(1.7, 3e6, 0, { leaps: i === HERE, deep: i < HERE + 8 ? 100 : 1.7 })), 8],
    ['from the middle of the world', 2 * HERE, (i) => step(1.7, 0, 0, i < HERE ? { eye: [0, 0, 0], deep: 1 } : { leaps: i === HERE }), 3],
    ['at rest', 2 * HERE, (i) => step(1.7, 0, 0, { deep: i < HERE ? 500 : 1.7 }), 8],
];

/** What was drawn: which level, and round where. Two drawings of the same place are as good as one. */
interface Drawn { readonly level: number; readonly middle: Vec3 }
const same = (a: Drawn | undefined, b: Drawn): boolean => !!a && a.level === b.level && Math.hypot(a.middle[0] - b.middle[0], a.middle[1] - b.middle[1], a.middle[2] - b.middle[2]) < 0.02 * 2 ** b.level;

/** The charts of one kind, as the shaders are told of them. */
class Followed {
    private readonly lies = new Map<number, Drawn>();
    /** Each layer that showed in the frame before, and how much. */
    private showed = new Map<number, number>();
    readonly wrong: string[] = [];
    /** Drawings, and those that took the place of one that showed by half or more: whatever they change is seen as a step. The first three. */
    drawn = 0; steps = 0;
    readonly first3: string[] = [];
    /** The layers drawn into in the frame before. */
    private last = new Set<number>();
    readonly name: string; private readonly first: number; private readonly count: number; private readonly before: number;
    constructor(name: string, first: number, count: number, before: number) { this.name = name; this.first = first; this.count = count; this.before = before; }

    frame(f32: Float32Array, u32: Uint32Array, eye: Vec3, when: string, sudden: boolean): void {
        const read = (k: number): { due: boolean; half: number; layer: number; shown: number; chart: Drawn } | null => {
            const at = k * WORDS, [lies, offset] = [u32[at + AT['lies']!]!, at + AT['offset']!];
            if (f32[at + AT['half_']!] === 0) return null;
            return { due: u32[at + AT['room']!] !== NOT_DUE, half: lies >>> 16, layer: lies >>> 8 & 0xff, shown: f32[at + AT['shown']!]!,
                chart: { level: lies & 0xff, middle: [eye[0] - f32[offset]!, eye[1] - f32[offset + 1]!, eye[2] - f32[offset + 2]!] } };
        };
        const at = (k: number): string => `${this.name} ${k}, ${when}`, asked: [string, ReturnType<typeof read> & object][] = [];
        for (let k = this.first; k < this.first + this.count; k++) {
            const now = read(k), was = read(k + this.before);
            if (now) asked.push([at(k), now]);
            if (was) asked.push([`${at(k)}, the one before`, { ...was, shown: 1 - (now?.shown ?? 1) }]);
        }
        const due = new Set<number>();
        for (const [, c] of asked) {
            if (!c.due) continue;
            this.drawn++;
            const old = this.lies.get(c.layer), share = this.showed.get(c.layer) ?? 0;
            if (!sudden && share >= 0.5 && old?.level === c.chart.level && !this.last.has(c.layer)) { this.steps++; if (this.first3.length < 3) this.first3.push(`${when}: level ${old.level}`); }
            due.add(c.layer);
            this.lies.set(c.layer, c.chart);
        }
        for (const [who, c] of asked) if (!same(this.lies.get(c.layer), c.chart)) this.wrong.push(`${who}: layer ${c.layer} holds ${JSON.stringify(this.lies.get(c.layer))} and not ${JSON.stringify(c.chart)}`);
        this.last = due;
        this.showed = new Map(asked.map(([, c]) => [c.layer, c.shown]));
    }
}

const SHARP_TO = constant(shaderText('sun'), 'SHARP_TO');
/** Of all charts of the land that are asked the one that holds least above the eye or below it: how much, in parts of its half, and which. Ground further up or down than its half is not on it. */
function holdsLeast(told: ArrayBuffer, deep: number): [number, number] {
    const f32 = new Float32Array(told), u32 = new Uint32Array(told);
    let least: [number, number] = [Infinity, -1];
    for (let k = 0; k < SUN; k++) {
        const at = k * WORDS, half = f32[at + AT['half_']!]!;
        if (half === 0 || deep > SHARP_TO * half) continue;             // the nearest ground is further off than it is asked
        let high = 0;
        for (let j = 0; j < 3; j++) high += f32[at + AT['offset']! + j]! * f32[at + AT['towards']! + j]!;
        const held = 1 - Math.abs(high) / half;
        if (held < least[0]) least = [held, u32[at + AT['lies']!]! & 0xff];
    }
    return least;
}

/** Charts that have the eye on them: half the edge of the smallest of the land, metres, how many there are of the land and the sky, and how many of the land were drawn before a larger one was there to say what shades it
 * from far off. `drawn` and `came`: for each place the frame in which the one there was drawn and that in which it first had the eye on it, or -1. `knows`: the frame whose ground it shows, its own or
 * that of the larger ones as they lay when it asked them, and `oldest` the oldest of those. */
interface OnHand { readonly least: number; readonly many: number; readonly deaf: number; readonly oldest: number }
function onHand(told: ArrayBuffer, i: number, drawn: Int32Array, came: Int32Array, knows: Int32Array): OnHand {
    const f32 = new Float32Array(told), u32 = new Uint32Array(told), there: [level: number, k: number][] = [];
    let least = Infinity, many = 0;
    for (let k = 0; k < ALL; k++) {
        const at = k * WORDS, half = f32[at + AT['half_']!]!, off = Math.hypot(...f32.subarray(at + AT['offset']!, at + AT['offset']! + 3));
        if (u32[at + AT['room']!] !== NOT_DUE) drawn[k] = i;
        if (!(off < half)) { came[k] = -1; continue; }
        many++;
        if (came[k] === -1) came[k] = i;
        if (k < SUN) { least = Math.min(least, half); there.push([u32[at + AT['lies']!]! & 0xff, k]); }
    }
    // Of those of one frame the larger are drawn first.
    let larger = i;
    for (const [, k] of there.sort((a, b) => b[0] - a[0])) {
        if (drawn[k] === i) knows[k] = larger;
        larger = Math.min(larger, drawn[k]!);
    }
    return { least, many, oldest: Math.min(...there.map(([, k]) => knows[k]!)), deaf: there.filter(([level, k]) => there.some(([larger, l]) => larger > level && came[l]! > drawn[k]!)).length };
}

interface View { readonly of: string; readonly from: number; readonly to: number }
/** Which pictures a program writes: the numbers of their bindings, from its own text. */
function written(program: string): ReadonlySet<number> {
    const text = ['chart-top', 'chart-land'].map((file) => shaderText(file)).find((one) => new RegExp(`fn ${program}\\(`).test(one)) ?? '';
    return new Set([...text.matchAll(/@binding\((\d+)\) var \w+ : texture_storage/g)].map((found) => Number(found[1])));
}

/**
 * Plans the charts of the land and sky along each way, and calls `each` with what the shaders are told in each frame. The first two are drawn as well, and where a program would read a
 * layer that it writes, `clash` hears of it: a card drops the whole frame for that.
 */
export function followCharts(ways: readonly Way[], each: (way: string, i: number, step: Step, told: ReadonlyMap<string, ArrayBuffer>) => void, clash: (what: string) => void = () => { /* nobody asks */ }): void {
    const all = globalThis as unknown as Record<string, unknown>, had = ['GPUBufferUsage', 'GPUTextureUsage', 'GPUBuffer'].map((name) => [name, all[name]] as const);
    class Pretended { readonly label: string; readonly size: unknown; constructor(d: { label?: string; size: unknown }) { this.label = d.label ?? ''; this.size = d.size; } createView(d?: GPUTextureViewDescriptor): View { const from = d?.baseArrayLayer ?? 0; return { of: this.label, from, to: from + (d?.arrayLayerCount ?? 1e3) }; } destroy(): void { /* nothing was made */ } }
    all['GPUBufferUsage'] = {}; all['GPUTextureUsage'] = {}; all['GPUBuffer'] = Pretended;
    try {
        for (const [name, frames, at] of ways) {
            const told = new Map<string, ArrayBuffer>(), programs = new Proxy({}, { get: (_, program: string) => ({ program, writes: written(program), getBindGroupLayout: () => ({}) }) });
            let running = { program: '', writes: new Set<number>() as ReadonlySet<number> }, now = '';
            const isView = (resource: object): resource is View => 'from' in resource;
            const pass = {
                setPipeline: (program: typeof running) => { running = program; }, dispatchWorkgroups: () => { /* on paper */ }, dispatchWorkgroupsIndirect: () => { /* on paper */ }, end: () => { /* on paper */ },
                setBindGroup: (_: number, entries: readonly { binding: number; resource: object }[]) => {
                    const views = entries.flatMap(({ binding, resource }) => (isView(resource) ? [{ ...resource, binding }] : []));
                    for (const mine of views) if (running.writes.has(mine.binding)) for (const other of views) {
                        if (other !== mine && other.of === mine.of && other.from < mine.to && mine.from < other.to) clash(`${now}: '${running.program}' reads ${other.of}, layer ${other.from}, and writes it`);
                    }
                },
            };
            const encoder = { clearBuffer: () => { /* on paper */ }, beginComputePass: () => pass } as unknown as GPUCommandEncoder;
            const device = {
                createBuffer: (d: { label?: string; size: number }) => new Pretended(d), createTexture: (d: { label?: string; size: number[] }) => new Pretended(d), createSampler: () => ({}), createBindGroup: (d: { entries: unknown }) => d.entries,
                queue: { writeBuffer: (to: Pretended, _: number, data: ArrayBuffer | Uint32Array) => { if (data instanceof ArrayBuffer) told.set(to.label, data.slice(0)); }, writeTexture: () => { /* the same again, for the look-up */ } },
            };
            const gpu = { device } as unknown as Gpu, land = new Charts(gpu, true);
            const some = new Pretended({ label: 'of the ground', size: 0 });
            land.attach({ ground: { nodes: some }, chunkCount: 1, pages: some, table: some, place: some, look: some } as unknown as Scene, some as unknown as GPUBuffer, programs as unknown as ChartPrograms);
            let leaps = 0, made = 0, since = 0;
            for (let i = 0; i < frames; i++) {
                const s = at(i);
                if (s.leaps) { leaps++; since = i; }
                if (i - since < COMES) made++;
                land.forecast = s.forecast ?? null;
                land.hurry = s.hurry ?? 0;
                told.clear();
                land.plan(s.eye, s.sun, s.deep, made, leaps, s.snow ?? 0);
                now = `${name}, frame ${i}`;
                land.draw(encoder, 1, () => ({}));
                each(name, i, s, told);
            }
        }
    } finally { for (const [name, value] of had) all[name] = value; }
}

export function followAll(clashes: string[] = []): Map<string, Followed[]> {
    const kinds = new Map<string, Followed[]>();
    let since = 0;
    followCharts(WAYS, (way, i, s, told) => {
        let of = kinds.get(way);
        if (!of) kinds.set(way, of = [new Followed('land', 0, SUN, ALL), new Followed('sky', SUN, ALL - SUN, ALL)]);
        since = s.leaps || s.sudden ? 0 : i === 0 ? ANOTHER : since + 1;
        const sudden = (s.hurry ?? 0) > 0 || since < ANOTHER;
        const lands = told.get('charts')!;
        for (const f of of) f.frame(new Float32Array(lands), new Uint32Array(lands), s.eye, `${way}, frame ${i}`, sudden);
    }, (what) => clashes.push(what));
    return kinds;
}

export async function chartLayerChecks(check: Check): Promise<void> {
    // Flown once, by whichever of these is asked for first: a fault in the planning is then a check that fails, and not the end of all checks.
    const clashes: string[] = [], fly = () => followAll(clashes);
    let flown: ReturnType<typeof fly> | null = null;
    const all = (): ReturnType<typeof fly> => (flown ??= fly());
    await check('Every layer of a chart that is asked holds what was drawn for it', async () => {
        let drawn = 0;
        for (const [way, of] of all()) {
            const wrong = of.flatMap((f) => f.wrong);
            must(wrong.length === 0, `${wrong.length} times a layer held something else. ${wrong.slice(0, 3).join('; ')}`);
            must(of.every((f) => f.drawn > 0), `${way}: nothing was drawn`);
            for (const f of of) drawn += f.drawn;
        }
        return `${drawn} drawings along ${WAYS.length} ways`;
    });
    await check('No program reads a layer of a chart that it writes', async () => {
        const drawn = [...all().values()].reduce((sum, of) => sum + of[0]!.drawn + of[1]!.drawn, 0);
        must(clashes.length === 0, `${clashes.length} times: ${clashes.slice(0, 3).join('; ')}`);
        return `${drawn} drawings of the land and the sky`;
    });
    // Drawn over what still shows, a chart changes at once all that has changed since: the sun has gone on, or finer ground has come. On the way out to orbit shadows of whole mountains went on so.
    await check('No chart takes the place of one that shows while an eye goes its way', async () => {
        const said: string[] = [];
        for (const [way, of] of all()) {
            const report = `${way}: ${of.map((f) => `${f.name} ${f.steps} of ${f.drawn}`).join(', ')}`;
            // While the sun is dragged the sky's are drawn faster than any can come in: the light of the sky goes on evenly with it.
            const most = way.includes('dragged') || way.includes('a little later') ? [0, Infinity, 4] : [0, 3, 4];
            must(of.every((f, k) => f.steps <= most[k]!), `${report}. ${of.flatMap((f) => f.first3).join('; ')}`);
            said.push(report);
        }
        return said.join('; ');
    });
    await check('Reversing a fast flight keeps the same scale of shadow charts', async () => {
        const widths: number[] = [], drawn = new Int32Array(ALL), came = new Int32Array(ALL), knows = new Int32Array(ALL);
        // Ten metres a frame each way, one frame at the turn.
        followCharts([['out and back', 112, (i) => step(25, 10 * Math.min(i, 159 - i), 0)]], (_, i, __, told) => {
            if (i >= 79) widths.push(2 * onHand(told.get('charts')!, i, drawn, came, knows).least);
        });
        must(Number.isFinite(widths[0]) && widths.every((x) => x === widths[0]), `smallest widths in metres ${widths.join(', ')}`);
        return `smallest chart ${widths[0]} m wide both ways`;
    });
    // Taken for speed, a leap left out the charts an eye so fast has no use of: near things had no shadow of their own for 18 frames after 100 m, and for 55 after 5000 km. And one laid in the middle of the world was
    // nowhere, a number divided by nothing, and never drawn again: 694 specks of light at a cliff in the checks, which draw two pictures before the eye is put anywhere.
    await check('After a leap the smallest charts are the right ones at once', async () => {
        const said: string[] = [], wrong: string[] = [];
        let oldest = Infinity;
        for (const [name, frames, at, most] of ALL_AT_ONCE) {
            const seen: OnHand[] = [], drawn = new Int32Array(ALL).fill(-1), came = new Int32Array(ALL).fill(-1), knows = new Int32Array(ALL).fill(-1);
            followCharts([[name, frames, at]], (_, i, __, told) => { seen.push(onHand(told.get('charts')!, i, drawn, came, knows)); });
            // As it is in the end, and the last frame in which it was not.
            const { least, many } = seen.at(-1)!, since = (off: (one: OnHand) => boolean): number => Math.max(0, seen.findLastIndex(off) + 1 - HERE);
            const right = since((one) => one.least !== least), all = since((one) => one.many < many), told_ = since((one) => one.deaf > 0);
            const ground = seen[HERE + BY_THEN]!.oldest - HERE, line = `${name} ${right}, ${all} and ${told_}`;
            said.push(line);
            if (name !== 'at rest') { oldest = Math.min(oldest, ground); if (ground < COARSE) wrong.push(`${name} the ground as it was ${ground} frames after`); }
            if (right > most || all > most + 5 || told_ > most + 5 || !(least < 8 && many > 30)) wrong.push(`${line}, ${many} charts, the smallest ${2 * least} m wide`);
        }
        const what = 'frames until the smallest is right, until all are there, and until each of the land has heard of all larger ones';
        must(wrong.length === 0, `${what}: ${wrong.join('; ')}`);
        return `${what}: ${said.join('; ')}. ${BY_THEN} frames after, all show the ground as it was ${oldest} frames after or later`;
    });
    // Laid on the ground itself, so that a climb would not draw them again, the smallest held too little of what stands over the eye: 0.44 of its half at the brink of a cliff, and 0.32 up along a wall.
    await check('A chart of the land holds what stands above the eye, as far off as it is asked', async () => {
        const said = new Map<string, [number, string]>();
        let since = 0, deep = 0;
        followCharts([...WAYS, ...BESIDE], (way, i, s, told) => {
            since = i === 0 || s.leaps || s.sudden || s.hurry ? 0 : since + 1;
            const jumped = Math.abs(s.deep - deep) > 0.3 * deep;
            deep = s.deep;
            if (since < 60 || jumped) return;                           // they are still coming, or have just heard of rock close by
            const [held, level] = holdsLeast(told.get('charts')!, s.deep), was = said.get(way);
            if (!was || held < was[0]) said.set(way, [held, `level ${level}, frame ${i}`]);
        });
        const all = [...said], short = all.filter(([, [held]]) => held < SHARP_TO + 0.05);
        must(all.length === WAYS.length + BESIDE.length && short.length === 0, `asked up to ${SHARP_TO} of its half off, but it holds only ${short.map(([way, [held, where]]) => `${held.toFixed(2)} ${way} (${where})`).join('; ')}`);
        const [way, [held]] = all.reduce((a, b) => (b[1][0] < a[1][0] ? b : a));
        return `asked up to ${SHARP_TO} of its half off, and ${held.toFixed(2)} of it above the eye and below at the least (${way}), along ${all.length} ways`;
    });
    await check('Starting the clock lets distant shadows finish fading in', async () => {
        // Refresh together while still. At sunset several levels then fall due
        // together, enough to take a layer from a fade only halfway through.
        const day = new Day(PLACE, 17.087), start = 160;
        const sunset: Way = ['sunset after a full refresh', 352, (i) => {
            if (i === start) day.toggle();
            day.step(1 / 60);
            return step(49, 0, 0, { sun: day.sun, forecast: day.forecast, hurry: i >= start - 11 && i < start - 3 ? 99 : 0, still: true });
        }];
        const last = new Float32Array(SUN);
        let largest = 0, fades = 0;
        followCharts([sunset], (_, i, __, told) => {
            const land = new Float32Array(told.get('charts')!);
            for (let k = 0; k < SUN; k++) {
                const now = land[k * WORDS + AT['shown']!]!;
                if (i >= start && last[k]! > 0 && last[k]! < 1) {
                    largest = Math.max(largest, now - last[k]!);
                    if (now === 1) fades++;
                }
                last[k] = now;
            }
        });
        const said = fades + ' fades completed, largest step ' + largest.toFixed(3);
        must(fades >= SUN && largest <= 1 / 8 + 1e-6, said);
        return said;
    });
    await check('Stopping the clock lets land finish at the same sun', async () => {
        const day = new Day(PLACE, 15.5);
        day.toggle();
        let destination = day.sun, drawn = 0;
        const pause: Way = ['let the last fade finish', 190, (i) => {
            if (i === 100) { destination = day.forecast!; day.toggle(); }
            day.step(i % 3 === 0 ? 1 / 30 : 1 / 90);
            if (i >= 100) must(gap(day.forecast!, destination) < 1e-10, 'pause kept predicting past the last fade');
            return step(1.7, 0, 0, { sun: day.sun, forecast: day.forecast });
        }];
        followCharts([pause], (_, i, s, told) => {
            if (i < 100) return;
            const land = new Float32Array(told.get('charts')!), bits = new Uint32Array(land.buffer);
            for (let k = 0; k < SUN; k++) {
                const at = k * WORDS;
                if (bits[at + AT['room']!] === NOT_DUE) continue;
                const p = at + AT['towards']!;
                const slope = land[at + AT['eye_on']! + 2]!;
                const high = dot(destination, [land[p]!, land[p + 1]!, land[p + 2]!]);
                must(Math.abs(Math.sin(Math.atan(slope)) - high) < 1e-6, 'land passed the stopping point');
                drawn++;
            }
            if (i >= 116) must(!day.advancing && gap(s.sun, destination) < 1e-10, 'clock failed to stop');
        });
        must(drawn > 0, 'no land charts drawn');
        day.set(23.999);
        day.toggle(); day.toggle();
        destination = day.forecast!;
        day.step(1);
        must(!day.advancing && gap(day.sun, destination) < 1e-10 && day.hours < 1, 'long frame crossing midnight');
        day.toggle(); day.toggle(); day.step(0.04); day.toggle(); day.step(1);
        must(day.running && day.hours > 0.016, 'quick restart');
        day.toggle(); day.set(7); day.step(1);
        must(!day.advancing && day.hours === 7 && day.forecast === null, 'manual time lost to a pending pause');
        return drawn + ' land charts, variable frame times, midnight, quick restart and manual override';
    });

    // Seasonal colour must refresh across the sky charts while the direct shadow follows the sun.
    await check('Charts keep up across every ring when the season or the sun is dragged and turned back', async () => {
        const lastSky = new Int32Array(ALL - SUN);
        let worstSky = 0;
        const seasonWay: Way = ['season dragged', 160, (i) => step(1.7, 0, 0, { still: true, snow: i >= 60 && i < 150 ? i - 59 : i >= 150 ? 91 : 0 })];
        const clashes: string[] = [];
        followCharts([seasonWay], (_, i, __, told) => {
            const lands = new Uint32Array(told.get('charts')!);
            for (let k = SUN; k < ALL; k++) if (lands[k * WORDS + AT['room']!] !== NOT_DUE) lastSky[lands[k * WORDS + AT['lies']!]! & 0xff] = i;
            if (i >= 75 && i < 150) {
                for (let lv = 5; lv <= 11; lv++) worstSky = Math.max(worstSky, i - lastSky[lv]!);
            }
        }, (what) => clashes.push(what));

        let afterReverse = -1;
        const reverseWay: Way = ['sun dragged and turned back', 150, (i) => {
            const t = i < 60 ? 0 : i < 105 ? 0.0045 * (i - 60) : 0.0045 * (45 - (i - 105));
            return step(12, 0, t, { still: true });
        }];
        followCharts([reverseWay], (_, i, __, told) => {
            if (i <= 105 || afterReverse >= 0) return;
            const lands = new Uint32Array(told.get('charts')!);
            for (let k = 0; k < SUN; k++) if (lands[k * WORDS + AT['room']!] !== NOT_DUE) afterReverse = i - 105;
        }, (what) => clashes.push(what));

        const report = 'Sky charts 5..11 waited ' + worstSky + ' frames, sunlight reversed after ' + afterReverse;
        must(clashes.length === 0 && worstSky <= 18 && afterReverse >= 0 && afterReverse <= 2, `${report}${clashes.length ? `; ${clashes[0]}` : ''}`);
        return report;
    });
}
