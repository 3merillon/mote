/**
 * WHY: the snow line and colour of the ground follow the date. Work out the line once for each hemisphere and let
 * each pixel ask how much of the land is white at that time of year (shaders/snow.wgsl).
 */
import { constant } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';

const THAWS = constant(shaderText('snow'), 'THAWS'), YEARS = constant(shaderText('snow'), 'YEARS');
const COLDEST = 0.04;                       // of a year after the shortest day
const TURN = 2 * Math.PI;
export interface SnowFigures {
    /** Metres that fall in the sixth part of a year where it always freezes. At zero, only weather or manual snow can whiten the ground. */
    falls: number;
    /** How far up and down the mountains the seasons move its line, in heights of 3200 m, and how much of a year there is at all (0: always the mean). */
    winter: number; seasons: number;
    /** Metres laid over everything, or taken off: `mote.snow`. */
    more: number;
    /** And those that snowfall has brought, apart from it, so that neither wipes out the other: for the weather to set. */
    fallen: number;
    /** How much it sparkles near the eye where the sun falls on it, times what is usual. 0: not at all. */
    glints: number;
    /** How much of it wind and warmth have taken off the narrow treads of steep ground, times what is usual. 0: none, and each of them is white. */
    swept: number;
    /** 0 to 1 from the middle of the north's winter to the next. */
    year: number;
}
export const SNOW: Readonly<SnowFigures> = { falls: 0.5, winter: 0.72, seasons: 1, more: 0, fallen: 0, glints: 1, swept: 1, year: 0.5 };

/** `piled` of snow.wgsl. */
export function piled(x: number, date: number): number {
    const turns = Math.acos(Math.min(1, Math.max(-1, -x))), all = 2 * turns - THAWS * (2 * Math.sin(turns) - x * (TURN - 2 * turns));
    const since = (date < -turns ? date + TURN : date) + turns, t = since - turns;
    const went = t > turns ? THAWS * Math.max(-x * (t - turns) - (Math.sin(t) - Math.sin(turns)), 0) : 0;
    return Math.max(Math.min(since, 2 * turns) - went + Math.max(all, 0) * (YEARS - since / TURN), 0);
}
/** Where the snow ends at a date: there lies a hand's breadth of it. More lies wherever it is colder. */
export function lineAt(date: number): number {
    let low = -1.2, high = 1.5;
    for (let k = 0; k < 24; k++) { const x = 0.5 * (low + high); if (piled(x, date) > 0.1) high = x; else low = x; }
    return high;
}
/** The date as an angle, 0 in the middle of winter, -pi to pi. */
const angleOf = (year: number): number => { const t = year - COLDEST; return TURN * (t - Math.floor(t + 0.5)); };

/** The date as the north and the south have it, and where the snow ends in each. It stands still nearly always, and finding the line takes 48 steps: so it is kept for the date last asked for. */
let known = { year: NaN, dates: [0, 0] as [number, number], lines: [0, 0] as [number, number] };
function linesOf(year: number): typeof known {
    if (year !== known.year) {
        const dates: [number, number] = [angleOf(year), angleOf(year + 0.5)];
        known = { year, dates, lines: [lineAt(dates[0]), lineAt(dates[1])] };
    }
    return known;
}

/** What the frame says of it: `Frame`, common.wgsl. */
export function snowNow(f: Readonly<SnowFigures>, active = true): Record<'snow_deep' | 'snow_swing' | 'snow_more' | 'snow_glints' | 'snow_swept', number> & Record<'snow_date' | 'snow_line', [number, number]> {
    const { dates, lines } = linesOf(f.year);
    return { snow_deep: active ? f.falls : 0, snow_swing: f.winter * f.seasons, snow_more: active ? f.more + f.fallen : 0, snow_glints: f.glints, snow_swept: f.swept, snow_date: dates, snow_line: lines };
}
