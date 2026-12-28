/**
 * WHY: the threads of a program share a little memory, and the device is asked for a fixed amount of it, for a card may have no more (device.ts). refine.wgsl and emit.wgsl take nearly all of that. One array
 * too many, and the browser refuses the program: the page then stands there without ground, after a wait of seconds. So it is added up here from the text alone, in milliseconds, with neither a card nor a
 * browser, by WGSL's own rules: only what an entry can come to counts, and each piece takes whole 16 bytes.
 */
import { SHARED_ROOM } from '../gpu/device.ts';
import type { Check } from './hands.ts';
import { must } from './tools.ts';
import { Wgsl } from './wgsl.ts';

const FILES = import.meta.glob<string>('../shaders/*.wgsl', { query: '?raw', import: 'default', eager: true });
/** `nearest` and `top-hit` are two files each, of which a card can run one (programs.ts). */
const text = (name: string): string => FILES[`../shaders/${name}.wgsl`] ?? FILES[`../shaders/${name}64.wgsl`]!;
/** Bytes that the threads of each program in a file share. */
export function shared(file: string, read = text): { program: string; bytes: number }[] {
    const own = read(file), uses = /^\/\/! uses (.+)$/m.exec(own)?.[1]?.trim().split(/\s+/) ?? [];
    const program = new Wgsl(file, ['common', ...uses, file].map(read).join('\n'));
    return program.entries().filter((entry) => entry.stage === 'compute').map((entry) => ({
        program: `${file}.${entry.name}`, bytes: entry.touches.reduce((sum, t) => sum + (t.space === 'workgroup' ? Math.ceil(program.size(t.type).bytes / 16) * 16 : 0), 0),
    }));
}

export async function sharedChecks(check: Check): Promise<void> {
    await check('What the threads of a program share fits in what the device is asked for', async () => {
        // First on a program that anybody can add up: 48 for three places of 12 bytes that lie 16 apart, 32 for a number and such a place, 16 for one number; and `other` is never asked for.
        const made = 'const N = 3u; struct Two { a : f32, b : vec3f }\nvar<workgroup> places : array<vec3f, N>; var<workgroup> two : Two; var<workgroup> one : atomic<u32>; var<workgroup> other : array<u32, 99>;\n'
            + '@compute @workgroup_size(1) fn main() { places[0] = two.b; deeper(); }\nfn deeper() { atomicStore(&one, 1u); }\nfn nobody() { other[0] = 1u; }';
        const [told] = shared('made', (name) => (name === 'made' ? made : ''));
        must(told?.bytes === 96, `it cannot add up: ${JSON.stringify(told)}, and not 96`);
        const names = Object.keys(FILES).map((path) => path.slice('../shaders/'.length, -'.wgsl'.length)).filter((name) => /@compute/.test(text(name)));
        const all = names.flatMap((name) => shared(name)).sort((a, b) => b.bytes - a.bytes), over = all.filter((p) => p.bytes > SHARED_ROOM);
        const say = (p: { program: string; bytes: number }): string => `${p.program} ${p.bytes}`;
        must(over.length === 0, `more than the ${SHARED_ROOM} bytes there are: ${over.map(say).join(', ')}`);
        const expected = names.reduce((n, name) => n + (text(name).replace(/\/\/[^\n]*/g, '').match(/@compute\b/g)?.length ?? 0), 0);
        must(expected > 0 && all.length === expected, `found ${all.length} of ${expected} compute entries`);
        return `${all.length} programs, the most of ${SHARED_ROOM} bytes: ${all.slice(0, 5).map(say).join(', ')}`;
    });
}
