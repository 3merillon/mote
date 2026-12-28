/**
 * WHY: that no piece of rock hangs in the air. Rock is broken level by level, and what one level leaves thin the next may cut through: over the rim of a cliff in the alps two slabs as long as an arm hung against the
 * sky, apart from all else. They are ground and not stones, so the check of the stones (seats.ts) never saw them. This one knows of no rule at all. It asks the finished ground, as it is drawn, at every
 * place of a grid before the eye whether there is rock, and follows the rock from place to place: whatever does not hang together with the rest is a lump. What touches the rim of the grid may go on beyond it, and is let be.
 */
import type { Vec3 } from '../camera.ts';
import { bearing, PLACES } from '../world/places.ts';
import type { Tools } from './light.ts';
import { count } from './tools.ts';

const STEP = 0.3;                                           // metres between two places of the grid: nothing thinner is asked for
const WIDE = 144, HIGH = 96, ALL = WIDE * WIDE * HIGH;      // of them
const PART = 500_000;                                       // asked at a time
const LEAST = 3;                                            // places in a lump, 30 cm on a side each, so 0.08 cubic metres together: a single one may be the tip of something

export interface Lump { places: number; at: Vec3 }           // `at`: its middle, as numbers in the grid

/** Of a grid of rock (1), air (0) and what nobody knows (2): the pieces of rock that touch neither the rest nor the rim. */
export function lumpsIn(grid: Uint8Array, wide: number, high: number): { lumps: Lump[]; rock: number } {
    const seen = new Uint8Array(grid.length), stack: number[] = [], lumps: Lump[] = [];
    let rock = 0;
    for (let first = 0; first < grid.length; first++) {
        if (grid[first] !== 1 || seen[first]) continue;
        let held = false, places = 0;
        const sum = [0, 0, 0];
        seen[first] = 1;
        stack.push(first);
        while (stack.length) {
            const i = stack.pop()!, x = i % wide, y = Math.floor(i / wide) % wide, z = Math.floor(i / wide / wide);
            places++; sum[0]! += x; sum[1]! += y; sum[2]! += z;
            if (x === 0 || y === 0 || z === 0 || x === wide - 1 || y === wide - 1 || z === high - 1) held = true;
            // Corner to corner counts as well: two places a hand apart with rock in both are seldom two pieces.
            for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
                if (x + a < 0 || y + b < 0 || z + c < 0 || x + a >= wide || y + b >= wide || z + c >= high) continue;
                const j = i + a + wide * (b + wide * c);
                if (grid[j] === 2) held = true;
                if (grid[j] === 1 && !seen[j]) { seen[j] = 1; stack.push(j); }
            }
        }
        rock += places;
        if (!held && places >= LEAST) lumps.push({ places, at: sum.map((v) => v / places) as Vec3 });
    }
    return { lumps: lumps.sort((a, b) => b.places - a.places), rock };
}

export async function lumpChecks(t: Tools & { truthAt(places: Vec3[]): Promise<{ metres: number; known: boolean; level: number }[]> }): Promise<void> {
    const { renderer, camera, check, must, stand, settle, truthAt } = t;
    /** The grid before the eye: from 3 m behind it to 40 m ahead, and from 9 m below it to 19 m above. */
    const look = async (place: Vec3, way: number): Promise<{ grid: Uint8Array; where(at: Vec3): Vec3; levels: number[] }> => {
        await stand(place, 1.7, 0, 0);
        const long = Math.hypot(...camera.eye), up = camera.eye.map((v) => v / long) as Vec3, flat = bearing(camera.eye, way).map((v) => v / 100) as Vec3;
        const side: Vec3 = [flat[1] * up[2] - flat[2] * up[1], flat[2] * up[0] - flat[0] * up[2], flat[0] * up[1] - flat[1] * up[0]];
        camera.look(camera.eye, camera.eye.map((v, k) => v + flat[k]! + 0.12 * up[k]!) as Vec3);
        await settle();
        const where = ([x, y, z]: Vec3): Vec3 => up.map((v, k) => STEP * ((z - 30) * v + (y - 10) * flat[k]! + (x - WIDE / 2) * side[k]!)) as Vec3;
        const grid = new Uint8Array(ALL), levels = new Array<number>(32).fill(0);
        for (let from = 0; from < ALL; from += PART) {
            const places = Array.from({ length: Math.min(PART, ALL - from) }, (_, n): Vec3 => { const i = from + n; return where([i % WIDE, Math.floor(i / WIDE) % WIDE, Math.floor(i / WIDE / WIDE)]); });
            (await truthAt(places)).forEach((v, n) => { grid[from + n] = v.known ? (v.metres < 0 ? 1 : 0) : 2; if (v.known && Math.abs(v.metres) < STEP) levels[v.level]!++; });
        }
        return { grid, where, levels };
    };
    await check('No piece of rock hangs in the air', async () => {
        const said: string[] = [];
        let lumps = 0, rock = 0, found = 0;
        try {
            renderer.resize(1600, 900);
            for (const [name, way] of [['alps', 100], ['cliff', 200], ['limestone', 180], ['sandstone', -90], ['granite', -90]] as [keyof typeof PLACES, number][]) {
                const { grid, where, levels } = await look(PLACES[name].at as Vec3, way), own = lumpsIn(grid, WIDE, HIGH);
                lumps += own.lumps.length; rock += own.rock;
                const worst = own.lumps[0];
                said.push(`${name}: ${own.lumps.length} lumps in ${count(own.rock)} places of rock, of levels ${levels.flatMap((n, l) => (n > 500 ? [l] : [])).join(' ')}`
                    + (worst ? `, the largest of ${(worst.places * STEP ** 3).toFixed(2)} m3, ${Math.hypot(...where(worst.at)).toFixed(0)} m away` : ''));
                if (name !== 'alps') continue;
                // Would it see one? A piece as large as a crate, put where there is air all round.
                for (let i = WIDE * WIDE * (HIGH - 8) + 9; i < ALL && !found; i += 7) {
                    const box = Array.from({ length: 125 }, (_, n) => i + n % 5 - 2 + WIDE * (Math.floor(n / 5) % 5 - 2 + WIDE * (Math.floor(n / 25) - 2)));
                    if (!box.every((j) => grid[j] === 0)) continue;
                    for (let n = 0; n < 125; n++) if ([n % 5, Math.floor(n / 5) % 5, Math.floor(n / 25)].every((v) => v > 0 && v < 4)) grid[box[n]!] = 1;
                    found = lumpsIn(grid, WIDE, HIGH).lumps.length - own.lumps.length;
                }
            }
        } finally { renderer.resize(800, 450); }
        const text = `${said.join('; ')}; of one put there by hand ${found} is found`;
        must(lumps === 0 && rock > 100_000 && found === 1, text);
        return text;
    });
}
