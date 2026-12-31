/**
 * WHY: a first visit waits for two compilers, and both write a function out in full wherever it is called. So a program is as long as all of its calls together, and a long function that is called from two
 * places is waited for twice. Nothing shows that but the wait: no picture changes and no test fails. This counts it from the text alone, so it needs neither a card nor a browser.
 * What is left out by a constant (`if (LEAF)`) counts here all the same, for that is only known to the compiler.
 */
import { compileTierOf, pickNextCompile, secondsOf, type Purpose } from '../gpu/programs.ts';
import type { Check } from './hands.ts';

const FILES = import.meta.glob<string>('../shaders/*.wgsl', { query: '?raw', import: 'default', eager: true });
const MOST = 33000;             // words that a program may be longer for calling one function from more than one place. A program of 100,000 words takes both compilers some seconds. Two things are left that come near: a foot is felt
const text = (name: string): string => FILES[`../shaders/${name}.wgsl`] ?? FILES[`../shaders/${name}64.wgsl`] ?? '';

export interface Twice { program: string; name: string; places: number; words: number; more: number }
/** Of each program in these files: how long it is once all calls are written out, and what is called from more than one place. */
export function writtenOut(file: string, read = text): { program: string; words: number; twice: Twice[] }[] {
    const own = read(file), uses = /^\/\/! uses (.+)$/m.exec(own)?.[1]?.trim().split(/\s+/) ?? [];
    const code = ['common', ...uses, file].map(read).join('\n').replace(/\/\/[^\n]*/g, ''), bodies = new Map<string, string>(), entries: string[] = [];
    for (const m of code.matchAll(/((?:@\w+(?:\([^)]*\))?\s*)*)\bfn\s+(\w+)\s*\(/g)) {
        let at = code.indexOf('{', m.index + m[0].length), deep = 0;
        const from = at;
        do { deep += code[at] === '{' ? 1 : code[at] === '}' ? -1 : 0; at++; } while (deep > 0 && at < code.length);
        bodies.set(m[2]!, code.slice(from, at));
        if (/@(compute|vertex|fragment)/.test(m[1]!) && new RegExp(`\\bfn\\s+${m[2]!}\\b`).test(own)) entries.push(m[2]!);
    }
    const calls = new Map([...bodies].map(([name, body]) => [name, [...body.matchAll(/\b(\w+)\s*\(/g)].map((m) => m[1]!).filter((c) => bodies.has(c))]));
    const words = new Map<string, number>();
    const whole = (name: string): number => {
        let n = words.get(name);
        if (n === undefined) { n = bodies.get(name)!.match(/\w+|[^\s\w]/g)!.length + calls.get(name)!.reduce((sum, c) => sum + whole(c), 0); words.set(name, n); }
        return n;
    };
    return entries.map((entry) => {
        const reached = new Set([entry]), places = new Map<string, number>();
        for (const name of reached) for (const c of calls.get(name)!) { reached.add(c); places.set(c, (places.get(c) ?? 0) + 1); }
        const program = `${file}.${entry}`;
        return { program, words: whole(entry), twice: [...places].map(([name, n]) => ({ program, name, places: n, words: whole(name), more: (n - 1) * whole(name) })).filter((t) => t.places > 1).sort((a, b) => b.more - a.more) };
    });
}

export async function lengthChecks(check: Check): Promise<void> {
    await check('What is long stands in a program once', async () => {
        // First on a program that anybody can count: `long` is six words, and stands there twice more than once.
        const [made] = writtenOut('made', (name) => (name === 'made' ? '@compute @workgroup_size(1) fn main() { long(); if (few) { long(); } other(); }\nfn other() { long(); }\nfn long() { sum = 1; }' : ''));
        if (made?.twice[0]?.name !== 'long' || made.twice[0].places !== 3 || made.twice[0].more !== 12) throw new Error(`it miscounts: ${JSON.stringify(made)}`);
        const all = Object.keys(FILES).map((path) => path.slice('../shaders/'.length, -'.wgsl'.length)).filter((name) => !name.startsWith('check-')).flatMap((name) => writtenOut(name)).sort((a, b) => b.words - a.words);
        const worst = all.flatMap((p) => p.twice).filter((t) => t.words > 1000).sort((a, b) => b.more - a.more);
        const say = (t: Twice): string => `${t.name} from ${t.places} places of ${t.program}, ${t.words} words each time`;
        const over = worst.filter((t) => t.more > MOST);
        if (over.length > 0) throw new Error(`called where a loop would do: ${over.map(say).join('; ')}`);
        const expected = Object.entries(FILES).filter(([name]) => !name.includes('/check-')).reduce(
            (n, [, s]) => n + (s.replace(/\/\/[^\n]*/g, '').match(/@(?:compute|vertex|fragment)\b/g)?.length ?? 0), 0);
        if (!expected || all.length !== expected) throw new Error(`found ${all.length} of ${expected} shader entries`);
        return `${all.length} programs, the longest ${all.slice(0, 3).map((p) => `${p.program} with ${p.words} words`).join(', ')}; the most that is called more than once is ${say(worst[0]!)}`;
    });

    await check('Programs wait in tiers of ground-making, drawing and digging, longest first in each, and the giants before all', async () => {
        const queue = (['empty picture', 'shade picture', 'edit-find digging', 'feet ground', 'refine ground', 'emit.splats digging'] as const).map((line) => {
            const [name, purpose] = line.split(' ') as [string, Purpose], weight = secondsOf(name);
            return { name, tier: compileTierOf(purpose, weight), weight };
        });
        const order: string[] = [];
        while (queue.length > 0) order.push(pickNextCompile(queue)!.name);
        const expected = ['emit.splats', 'refine', 'feet', 'shade', 'empty', 'edit-find'];
        if (order.join(',') !== expected.join(',')) throw new Error(`wrong compile order: ${order.join(' -> ')}`);
        return order.join(' -> ');
    });
}
