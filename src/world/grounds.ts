/** WHY: which kinds of ground the world is made with, said once for every shader. The making passes, the walker's feet
 * and the tools must all know the same stones, so this is set before any shader is made and never changes after.
 *
 * `?grounds=0` leaves them all out, `?grounds=columns,clay` keeps those two alone, `?grounds=-wind` leaves one out. */
import type { Vec3 } from '../camera.ts';
import { classic } from './atlas.ts';

export const kinds = ['columns', 'blocks', 'shingle', 'pebbles', 'clay', 'wind', 'soil'] as const;
export type Kind = (typeof kinds)[number];
export type Grounds = Record<Kind, boolean>;

export function read(text: string | null): Grounds {
    const words = (text ?? '').split(',').map((w) => w.trim()).filter(Boolean);
    const only = words.some((w) => !w.startsWith('-') && w !== '1');
    return Object.fromEntries(kinds.map((k) => [k, (only ? words.includes(k) : true) && !words.includes('-' + k)])) as Grounds;
}

/** The surveyed classic world keeps the ground its checks were measured on. */
export const grounds: Grounds = read(classic ? '0' : new URLSearchParams(globalThis.location?.search).get('grounds'));

/** A slab of jointed rock in the hills behind the landing beach, for the bench and the checks: no destination has one near. */
export const slab = (() => {
    const at = [-0.2210844831, 0.3549461769, -0.9083693427] as const;
    const flat = Math.hypot(at[0], at[2]);
    return { id: 'slab', centre: [...at] as Vec3, east: [at[2] / flat, 0, -at[0] / flat] as Vec3 };
})();

/** For the shaders, read as each one is made: a kind left out costs nothing. */
export function groundConstants(): string {
    return kinds.map((k) => `const WITH_${k.toUpperCase()} = ${grounds[k]};`).join('\n');
}
