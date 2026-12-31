/**
 * WHY: what the checks have to know of the shaders to read what those wrote. All of it is taken from the shaders' text: a number that is written out a second time goes on saying the old thing
 * when the first one changes, and a check that reads the wrong place says nothing at all.
 */
import { constant, structLayout } from '../gpu/layout.ts';
import { COMMON, shaderText } from '../gpu/programs.ts';

/** How many of them a list in a shader's struct has room for. */
function room(wgsl: string, struct: string, list: string): number {
    const found = new RegExp(`struct\\s+${struct}\\s*\\{[^}]*\\b${list}\\s*:\\s*array<\\w+,\\s*(\\w+?)u?>`).exec(wgsl)?.[1];
    if (found === undefined) throw new Error(`no list ${list} in the struct ${struct}`);
    return /^\d/.test(found) ? Number(found) : constant(wgsl, found);
}

export const NUMBER = constant(COMMON, 'NUMBER');
/** Metres to one step of the whole numbers that places are kept in. */
export const STEP = constant(shaderText('field'), 'STEP');
/** `List`, stones.wgsl: the job, then the stones, then what was dug out there or put in. */
export const LIST_BYTES = structLayout(shaderText('forest'), 'Job').size + 16 + structLayout(shaderText('stones'), 'Stone').size * room(shaderText('stones'), 'List', 'stones')
    + 16 + structLayout(shaderText('edits'), 'Edit').size * room(shaderText('stones'), 'List', 'shapes');
