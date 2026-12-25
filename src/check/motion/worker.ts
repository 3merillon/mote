/** WHY: keep the inspector responsive during the supersampled reference runs. */
import { runE4Suite } from './e4.ts';
import { runE5Suite } from './e5.ts';

const e4 = runE4Suite();
postMessage({ e4, e5: runE5Suite(e4.gatePassed) });
