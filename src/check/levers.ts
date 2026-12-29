/** Check that the README lists each public console control and its default value. */
import README from '../../README.md?raw';
import { DEFAULT_LOOK } from '../gpu/look.ts';
import { leversOf, type Turned } from '../levers.ts';
import STAGE from '../stage-ground.ts?raw';
import type { Check } from './hands.ts';
import { must } from './tools.ts';

/** What is missing from this text or wrong in it. */
function wrongs(readme: string): string[] {
    const said: string[] = [], all = Object.keys(leversOf({ renderer: { look: { ...DEFAULT_LOOK }, upscaler: {} }, gpu: { errors: [] } } as unknown as Turned));
    // Read the terrain controls from source so the check runs without a GPU.
    const own = /\n( +)levers: \{\n([\s\S]*?)\n\1\},/.exec(STAGE)![2]!, step = /^ */.exec(own)![0];
    for (const line of own.split('\n').filter((l) => l.startsWith(step)).map((l) => l.slice(step.length))) {
        if (/^\w/.test(line)) for (const part of line.includes('(') ? [line] : line.split(', ')) all.push(/^\w+/.exec(part)![0]);
    }
    for (const name of all) if (!new RegExp(`mote\\.${name}\\b`).test(readme)) said.push(`mote.${name} has no line`);
    const starts = new Map<string, string>();        // by the name of the figure, or `mote.` and that of the lever: from rows whose last cell says it
    for (const row of readme.split('\n')) {
        const cells = /^\| (.*) \|$/.exec(row.trim())?.[1]?.split(' | ');
        if (!cells || cells.length < 3) continue;
        const names = [...cells[0]!.matchAll(/`((?:mote\.)?\w+)(?:\([^`]*)?`/g)].map((m) => m[1]!), values = cells.at(-1)!.split(', ');
        names.forEach((name, i) => { if (!starts.has(name)) starts.set(name, values[i]?.trim() ?? ''); });
    }
    const look = DEFAULT_LOOK as unknown as Readonly<Record<string, unknown>>;
    for (const name of all) if (typeof look[name] === 'number' || typeof look[name] === 'boolean') {
        const told = starts.get(`mote.${name}`);
        if (told !== String(look[name])) said.push(`mote.${name} starts at ${String(look[name])}, and not at ${told ?? 'nothing one could read'}`);
    }
    must(all.length > 30, 'The list of levers is incomplete');
    return said;
}

export async function leverChecks(check: Check): Promise<void> {
    await check('README names every lever, with the value each starts at', async () => {
        const said = wrongs(README);
        must(said.length === 0, said.join('; '));
        // Verify that removing a documented control actually fails the check.
        const spoilt = wrongs(README.replace(/\n\| `mote\.haze[^\n]*/, ''));
        must(spoilt.some((s) => s.includes('haze has no line')), 'Did not catch a missing haze lever');
        return 'all of them';
    });
}
