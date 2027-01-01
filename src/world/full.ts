/**
 * WHY: a cell of the table that every brick finds its shapes in has room for some three thousand (edit-table.wgsl). Whoever works at one figure for an hour can fill it. Then it forgot the oldest it had, and the cell beside it
 * did not: one brick had the hole and the next one the rock, and through the cut between them one looked out of the world. So where a cell is all but full the spade takes nothing more
 * that would only make it fuller, until something has made room (`fits`, edits.ts). That is asked of the host's own list, and only once the card says that some cell is that full.
 */
import { constant } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';
import { ROUGHEST, firstOf, touching, type Edit } from './shapes.ts';

const ROOT_CELL = constant(shaderText('field'), 'ROOT_CELL'), CELLS = 16;
/** What `box_near` adds, edits.wgsl: two cells round the brick, two more that a shape has a say in, and so much of its radius round a shape. */
const ROUND = constant(shaderText('edits'), 'FIELD_HALF') - CELLS / 2 + constant(shaderText('edits'), 'TAKES_TO'), LENDS = 2 * constant(shaderText('edits'), 'RISEN');

/** The cells that a shape would lie in: so many of its own size lie in the fullest of them. Long ones count as the ball round them, so it is never too few. */
export function mostBeside(all: ArrayBuffer, count: number, edit: Edit): number {
    const { at, to = [0, 0, 0], radius, end = radius, rough = ROUGHEST } = edit, first = firstOf(Math.max(radius, end)), cell = ROOT_CELL / 2 ** first, wide = CELLS * cell;
    const reach = Math.max(radius, end) * (1 + rough + LENDS) + ROUND * cell, low = at.map((v, k) => Math.floor((v + Math.min(0, to[k]!) - reach) / wide)), high = at.map((v, k) => Math.floor((v + Math.max(0, to[k]!) + reach) / wide));
    const near = touching(all, count, at, Math.hypot(...to) + reach + 2 * wide).flatMap((s) => (s.first === first ? [{ at: s.at.map((v, k) => v + s.to[k]! / 2), reach: Math.hypot(...s.to) / 2 + Math.max(s.radius, s.end) * (1 + s.rough + LENDS) }] : []));
    let most = 0;
    for (let x = low[0]!; x <= high[0]!; x++) for (let y = low[1]!; y <= high[1]!; y++) for (let z = low[2]!; z <= high[2]!; z++) {
        const middle = [x, y, z].map((v) => (v + 0.5) * wide), half = wide / 2 + ROUND * cell;
        most = Math.max(most, near.filter((s) => Math.hypot(...s.at.map((v, k) => Math.max(0, Math.abs(v - middle[k]!) - half))) < s.reach).length);
    }
    return most;
}
