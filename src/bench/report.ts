/**
 * The public result is built only from known labels and measured numbers.
 * Adapter descriptions, browser strings and page addresses stay out of it.
 */
import type { Gpu } from '../gpu/device.ts';

export interface StageResult {
    name: string;
    fps: number;
    meanMs: number;
    p99Ms: number;
    drawn: number;
    shown: number;
}

export interface BenchResult {
    version: 'v5';
    quick: boolean;
    gpu: string;
    browser: string;
    atomicsBits: 64 | 32;
    roomGb: number;
    timed: boolean;
    stages: StageResult[];
    escapeFps: number | null;
    /** Ms from when a cut was asked for until it was in the picture, on average. */
    cutMs: number | null;
    meanMs: number;
    p99Ms: number;
    shown: number;
    passes: { ground: number; light: number; draw: number } | null;
    tweet: string;
}

// A driver can add a device ID or other arbitrary text to its description.
// Only emit the recognised part of a model, and only on explicit request.
const VENDORS = ['NVIDIA', 'AMD', 'Intel', 'Apple', 'Qualcomm', 'ARM'];
const FAMILIES = ['Pascal', 'Volta', 'Turing', 'Ampere', 'Ada', 'Blackwell', 'RDNA1', 'RDNA2', 'RDNA3', 'RDNA4',
    'Gen9', 'Gen11', 'Gen12LP', 'Xe', 'Xe2', 'Xe3', 'Apple7', 'Apple8', 'Apple9', 'Apple10', 'Vega'];
const MODELS = [
    /\b(?:RTX|GTX) [1-6]\d{3}(?: Ti)?(?: SUPER)?\b/i, /\bRX [5-9]\d{2,3}(?: XTX| XT)?\b/i,
    /\bArc [AB]\d{3}\b/i, /\bM[1-9](?: Pro| Max| Ultra)?\b/i,
];
export function gpuTag(info: Gpu['info'], details = false): string {
    const vendor = VENDORS.find(s => s.toLowerCase() === info?.vendor.toLowerCase());
    if (!vendor || !info) return 'WebGPU';
    if (details) {
        for (const pattern of MODELS) {
            const model = pattern.exec(info.description)?.[0];
            if (model) return vendor + ' ' + model.toUpperCase();
        }
    }
    const family = FAMILIES.find(s => s.toLowerCase() === info.architecture.toLowerCase());
    return family ? vendor + ' ' + family : vendor;
}

export function browserTag(ua: string, details = false): string {
    const match = /Edg\/(\d{1,3})\b/.exec(ua) ?? /Chrome\/(\d{1,3})\b/.exec(ua) ?? /Firefox\/(\d{1,3})\b/.exec(ua);
    const name = match?.[0].startsWith('Edg') ? 'Edge' : match?.[0].startsWith('Firefox') ? 'Firefox' :
        match ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    if (!details) return name;
    const os = /Windows/.test(ua) ? 'Win' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' :
        /Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'CrOS' : /Linux/.test(ua) ? 'Linux' : '';
    return [name, match?.[1], os].filter(Boolean).join(' ');
}

export function formatBenchTweet(run: Omit<BenchResult, 'tweet'>): string {
    const [dunes, ice, dig, final] = run.stages;
    const last = final!.name === 'Trench bend' ? 'Trench' : 'Tree';
    const p = run.passes;
    const parts = [
        'mote flight v5' + (run.quick ? ' quick' : ''),
        run.gpu + ' / ' + run.browser,
        run.atomicsBits + 'b, ' + run.roomGb + 'GB terrain',
        (run.timed ? 'GPU' : 'Wall') + ' fps 1080p',
        'Dunes ' + dunes!.fps + ', Ice ' + ice!.fps + ', Dig ' + dig!.fps + ', ' + last + ' ' + final!.fps
            + (run.escapeFps === null ? '' : ', >1000km/s ' + run.escapeFps),
        'mean/p99 ' + run.meanMs.toFixed(1) + '/' + run.p99Ms.toFixed(1) + 'ms',
        ...(run.cutMs === null ? [] : ['cuts ' + run.cutMs + 'ms']),
        'shown ' + run.shown + 'fps',
    ];
    const split = p ? ' | ground/light/draw ' + [p.ground, p.light, p.draw].map(ms => ms.toFixed(1)).join('/') + 'ms' : '';
    const line = parts.join(' | ');
    // Leave some room for whoever wants to add a word. No address in it: a post would turn that into a link.
    return line.length + split.length <= 256 ? line + split : line;
}

/** Read the compact results without trusting hardware text as markup. */
export function parseBenchTweet(text: string) {
    const parts = text.trim().split(' | '), cuts = /^cuts (\d+)ms$/.exec(parts[6] ?? '');
    if (cuts) parts.splice(6, 1);
    const [title, device, mode, source, flights, times, shown, split, extra] = parts;
    const hardware = /^([a-zA-Z0-9 ]+) \/ ([a-zA-Z0-9 ]+)$/.exec(device ?? '');
    const setup = /^(32|64)b, (\d+(?:\.\d+)?)GB terrain$/.exec(mode ?? '');
    const stages = /^Dunes (\d+), Ice (\d+), Dig (\d+), (Tree|Trench) (\d+)(?:, >1000km\/s (\d+))?$/.exec(flights ?? '');
    const cost = /^mean\/p99 (\d+\.\d)\/(\d+\.\d)ms$/.exec(times ?? '');
    const rate = /^shown (\d+)fps$/.exec(shown ?? '');
    const pass = /^ground\/light\/draw (\d+\.\d)\/(\d+\.\d)\/(\d+\.\d)ms$/.exec(split ?? '');
    if (!/^mote flight v5( quick)?$/.test(title ?? '') || !hardware || !setup || !stages || !cost || !rate ||
        !/^(GPU|Wall) fps 1080p$/.test(source ?? '') || (split !== undefined && !pass) || extra !== undefined) return null;
    return {
        version: 'v5', quick: title!.endsWith(' quick'), gpu: hardware[1], browser: hardware[2],
        atomicsBits: Number(setup[1]), roomGb: Number(setup[2]), timed: source!.startsWith('GPU'),
        fps: [stages[1], stages[2], stages[3], stages[5]].map(Number), finale: stages[4],
        escapeFps: stages[6] ? Number(stages[6]) : null, cutMs: cuts ? Number(cuts[1]) : null,
        meanMs: Number(cost[1]), p99Ms: Number(cost[2]), shown: Number(rate[1]),
        passes: pass && { ground: Number(pass[1]), light: Number(pass[2]), draw: Number(pass[3]) },
    };
}
