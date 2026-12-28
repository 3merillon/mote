/**
 * WHY: the checks that need neither a card nor a page, in one list, so that the quick run (scripts/hands.ts) and the full one (check.ts) cannot differ.
 */
import { chartLayerChecks } from './chart-layers.ts';
import { cockpitChecks } from './cockpit.ts';
import { diveChecks } from './dives.ts';
import { groupChecks } from './groups.ts';
import { handChecks, type Check } from './hands.ts';
import { hostChecks } from './host.ts';
import { anyKeyChecks } from './anykeys.ts';
import { backwardsChecks } from './backwards.ts';
import { landingChecks } from './landings.ts';
import { lengthChecks } from './lengths.ts';
import { levelChecks } from './level.ts';
import { leverChecks } from './levers.ts';
import { nightChecks } from './nights.ts';
import { sharedChecks } from './shared.ts';
import { walkingChecks } from './walking.ts';

export async function freeChecks(check: Check): Promise<void> {
    for (const run of [handChecks, walkingChecks, levelChecks, diveChecks, landingChecks, anyKeyChecks, backwardsChecks, cockpitChecks, leverChecks, hostChecks, nightChecks, chartLayerChecks, sharedChecks, groupChecks, lengthChecks]) await run(check);
}
