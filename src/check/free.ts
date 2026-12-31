/**
 * WHY: the checks that need neither a card nor a page, in one list, so that the quick run (scripts/hands.ts) and the full one (check.ts) cannot differ.
 */
import { airChecks } from './air.ts';
import { changeChecks } from './changes.ts';
import { cockpitChecks } from './cockpit.ts';
import { diveChecks } from './dives.ts';
import { dugFlightChecks } from './dug-flight.ts';
import { glowChecks } from './aglow.ts';
import { groupChecks } from './groups.ts';
import { handChecks, type Check } from './hands.ts';
import { hostChecks } from './host.ts';
import { anyKeyChecks } from './anykeys.ts';
import { backwardsChecks } from './backwards.ts';
import { impactHands } from './impacts.ts';
import { landingChecks } from './landings.ts';
import { lengthChecks } from './lengths.ts';
import { levelChecks } from './level.ts';
import { leverChecks } from './levers.ts';
import { sunStandChecks } from './sun-stand.ts';
import { sharedChecks } from './shared.ts';
import { walkingChecks } from './walking.ts';

export async function freeChecks(check: Check): Promise<void> {
    for (const run of [handChecks, walkingChecks, levelChecks, diveChecks, dugFlightChecks, landingChecks, anyKeyChecks, backwardsChecks, cockpitChecks, leverChecks, hostChecks, sunStandChecks, sharedChecks, groupChecks, lengthChecks, changeChecks, glowChecks, impactHands, airChecks]) await run(check);
}
