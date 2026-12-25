/**
 * WHY: `npm run check`. Runs src/check/check.ts in real Chrome on the real card and prints what it found, then opens
 * the page a visitor opens and checks that it starts. Anything the browser said in its console fails the run too.
 * `npm run check -- flight` runs only the checks with that word in their name. `npm run check -- special grounds=0` asks the
 * checks of the special grounds of a world made otherwise, here without them.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { openPage, ready } from './chrome.ts';
import { atlasHolds } from './atlas.ts';
import { treesHold } from './trees.ts';
import { meadowHolds } from './meadow.ts';
import { sandHolds } from './sand.ts';
import { soilsHold } from './soils.ts';
import { clothHolds } from './cloth.ts';
import { cloudsHold, cloudsKeepOff } from './clouds.ts';
import { fogHolds, starsHold } from './night.ts';
import { earthHolds } from './earth.ts';
import { openSeaHolds } from './open-sea.ts';
import { duskHolds } from './dusk.ts';
import { farHolds } from './far.ts';
import { floraHolds } from './flora.ts';
import { soundHolds } from './sound.ts';
import { serve } from './serve.ts';

interface Outcome { name: string; pass: boolean; detail: string }

const only = process.argv[2]?.toLowerCase();
const named = (name: string): boolean => !only || only.split('|').some((w) => name.toLowerCase().includes(w));

/** The page a visitor opens (index.html): behind its start-up screen until the ground is in, then the world and the panel,
 * which links to the source and the author and shuts to a circle by its title bar (a click or H) with the mark never
 * moving; the eye stands on the sand; the frame rate in its corner has a switch; not a word in the console. */
const PAGE = 'The page starts on foot at the beach with an item wheel, behind its loading screen; its title bar shuts and opens the panel; the console stays silent';
async function checkPage(url: string): Promise<Outcome> {
    const began = Date.now();
    const page = await openPage(url);
    try {
        await ready(page, 120);
        const seconds = (Date.now() - began) / 1000;
        const { wrong, above } = await page.evaluate<{ wrong: string[]; above: number }>(`(async () => {
            const wrong = [];
            const at = (id) => document.getElementById(id);
            const seen = (id) => !at(id).hidden && getComputedStyle(at(id)).display !== 'none';
            const expect = (truth, words) => { if (!truth) wrong.push(words); };
            expect(!seen('loading'), 'the loading screen is still there');
            const button = at('toggle');
            const mark = button.querySelector('.mark');
            const place = () => { const r = mark.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join(','); };
            const open = (yes) => seen('panel') && at('panel').classList.contains('shut') !== yes
                && button.getAttribute('aria-expanded') === String(yes) && at('panel-body').inert !== yes && at('links').inert !== yes;
            expect(open(false), 'the panel did not start as a circle');
            button.click();
            expect(open(true), 'the panel did not come with its button');
            expect(!seen('about') && !seen('trouble'), 'the page shows trouble: ' + at('why').textContent + at('trouble').textContent);
            const links = [...at('links').querySelectorAll('a')].filter((a) => a.getClientRects().length > 0).map((a) => a.href);
            expect(links.includes('https://github.com/3merillon/mote') && links.includes('https://x.com/3merillon'),
                'the panel does not show the links to the source and the author: ' + links.join(', '));
            expect(seen('rate') && /^[0-9]+ fps$/.test(at('rate').textContent), 'no frame rate in the corner: ' + at('rate').textContent);
            const before = place();
            button.click();
            expect(open(false), 'the title bar did not shut the panel');
            expect(place() === before, 'the mark moved when the panel shut: ' + before + ' to ' + place());
            button.click();
            expect(open(true), 'the circle did not open the panel again');
            expect(place() === before, 'the mark moved when the panel opened: ' + before + ' to ' + place());
            const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code }));
            key('KeyH');
            expect(open(false), 'H did not shut the panel');
            key('KeyH');
            expect(open(true), 'H did not open the panel again');
            // The walker waits for the bay to settle before taking the eye.
            const walk = [...at('controls').querySelectorAll('button')].find((b) => b.textContent.startsWith('Walk'));
            let above = NaN;
            for (let i = 0; i < 60; i++) {
                above = Number(at('rows').textContent.match(/Above the ground([0-9.]+) m/)?.[1]);
                if (window.mote.camera.walking && above > 0 && walk?.getAttribute('aria-pressed') === 'true') break;
                await new Promise((done) => setTimeout(done, 50));
            }
            expect(window.mote.camera.walking && walk && walk.getAttribute('aria-pressed') === 'true', 'the eye does not walk at the start');
            expect(above > 1 && above < 3, 'the eye did not start near the ground: ' + above + ' m above it');
            const rate = [...at('controls').querySelectorAll('button')].find((b) => b.textContent.startsWith('Frame rate'));
            rate?.click();
            expect(rate && !seen('rate') && rate.getAttribute('aria-pressed') === 'false', 'the switch did not hide the frame rate');
            rate?.click();
            expect(rate && seen('rate') && rate.getAttribute('aria-pressed') === 'true', 'the switch did not show the frame rate again');
            button.click();
            const frame = () => new Promise(requestAnimationFrame);
            const {camera, renderer} = mote;
            const sea = renderer.water;
            const speed = camera.speed;
            const eye = [...camera.eye];
            expect(sea.enabled && !renderer.cloth, 'expected water and empty hands');
            key('Tab');
            expect(seen('wheel'), 'missing item wheel');
            at('view').dispatchEvent(new WheelEvent('wheel', {deltaY: 100, bubbles:true}));
            key('Enter');
            await frame();
            const cloth = renderer.cloth;
            expect(!seen('wheel') && cloth?.fabric === 1 && camera.speed === speed, 'scroll did not place tartan');
            key('Tab');
            key('ArrowRight');
            key('Enter');
            await frame();
            expect(cloth && renderer.cloth === cloth && cloth.fabric === 2 && !camera.held.size, 'denim selection moved the player or replaced the solver');
            key('KeyY');
            await frame();
            expect(!sea.enabled && renderer.cloth === cloth, 'water switch lost cloth');
            key('KeyY');
            await frame();
            expect(sea.enabled && renderer.water === sea && renderer.cloth === cloth, 'water did not return');
            key('Tab');
            key('Escape');
            expect(!seen('wheel') && renderer.cloth === cloth, 'cancel lost cloth');
            key('Tab');
            at('sectors').querySelectorAll('button')[3].click();
            await frame();
            expect(!renderer.cloth && Math.hypot(...camera.eye.map((v,i)=>v-eye[i])) < 0.02, 'removal failed or the wheel moved the camera');
            return { wrong, above };
        })()`);
        const trouble = page.trouble.map((text) => `the browser said: ${text}`);
        const all = [...wrong, ...trouble];
        return { name: PAGE, pass: all.length === 0, detail: all.length ? all.join('; ') : `ready in ${seconds.toFixed(1)} s, standing ${above} m above the ground` };
    } catch (error) {
        return { name: PAGE, pass: false, detail: error instanceof Error ? error.message : String(error) };
    } finally {
        await page.close();
    }
}

const ATLAS = 'World atlas travel and seed repeatability';
const TREES = 'Trees shade the ground and move in the wind';
const MEADOW = 'Coastal meadow moves and recovers';
const SHORE = 'Shore SDF follows the flooded bank';
const SAND = 'Sand moves, holds footprints and floods';
const SOILS = 'Every soft ground takes prints in its own way';
const CLOTH = 'Cloth drapes, lifts, releases and makes a wake';
const SOUND = 'World sound after a gesture';
const CLOUDS = 'Clouds hang where their shadows say, hold still and cover the sea from above';
const APART = 'No cloud smears beyond the globe or lies on a high plain';
const FAR = 'The far forest is the near one, and the hills beyond keep its light';
const FLORA = 'Flowers and bushes keep their place and grow only where they may';
const OPEN = 'The open sea is the sum of its waves, as high and as white as the wind makes it, and stays where it is';
const DUSK = 'The sea is never brighter than its sky, and rays stay below the clouds';
const FOG = 'Fog lies in the valley at sunrise, not on the hills nor in the desert, and is gone by day';
const STARS = 'The stars stand where they truly stand, behind the ground, and not by day';
const EARTH = 'The real Earth has its cities, seas, sand and ice where they are';
const server = await serve();
let failed = 0;
try {
    // The ground, lighting and water references use surveyed coordinates of the classic world. The grounds with a shape of
    // their own lie only in the visitor's.
    let ran = 0;
    for (const world of only?.includes('special') ? [`special&${process.argv[3] ?? ''}`] : ['world=classic', 'special']) {
        const page = await openPage(`${server.url}check.html?${world}${only ? `&only=${encodeURIComponent(only)}` : ''}`);
        try {
            await ready(page, 2400);     // an M1 Max takes some 20 minutes, an RTX 3080 less than ten
            const outcomes = await page.evaluate<Outcome[]>('window.outcomes');
            ran += outcomes.length;
            for (const o of outcomes) {
                console.log(`${o.pass ? 'pass' : 'FAIL'}  ${o.name}: ${o.detail}`);
                if (!o.pass) failed++;
            }
            for (const { name, url } of await page.evaluate<{ name: string; url: string }[]>('window.pictures')) {
                mkdirSync('scratch', { recursive: true });
                const file = `scratch/fail-${name.replace(/\W+/g, '-')}.png`;
                writeFileSync(file, Buffer.from(url.split(',')[1]!, 'base64'));
                console.log(`      ${file}: the splats, the exact picture, and where they differ`);
            }
            for (const text of page.trouble) { console.log(`FAIL  the browser said: ${text}`); failed++; }
        } finally {
            await page.close();
        }
    }
    if (ran === 0 && !named(PAGE) && !named(SOUND) && !named(CLOTH) && !named(SAND) && !named(SOILS) && !named(SHORE) && !named(TREES) && !named(MEADOW) && !named(ATLAS) && !named(CLOUDS) && !named(APART) && !named(FAR) && !named(FLORA) && !named(DUSK) && !named(OPEN) && !named(FOG) && !named(STARS) && !named(EARTH)) { console.log('FAIL  no check ran'); failed++; }
    if (named(ATLAS)) {
        try { console.log(`pass  ${ATLAS}: ${await atlasHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${ATLAS}: ${error}`); failed++; }
    }
    if (named(TREES)) {
        try { console.log(`pass  ${TREES}: ${await treesHold(server.url)}`); }
        catch (error) { console.log(`FAIL  ${TREES}: ${error}`); failed++; }
    }
    if (named(CLOUDS)) {
        try { console.log(`pass  ${CLOUDS}: ${await cloudsHold(server.url)}`); }
        catch (error) { console.log(`FAIL  ${CLOUDS}: ${error}`); failed++; }
    }
    if (named(APART)) {
        try { console.log(`pass  ${APART}: ${await cloudsKeepOff(server.url)}`); }
        catch (error) { console.log(`FAIL  ${APART}: ${error}`); failed++; }
    }
    if (named(FAR)) {
        try { console.log(`pass  ${FAR}: ${await farHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${FAR}: ${error}`); failed++; }
    }
    if (named(FLORA)) {
        try { console.log(`pass  ${FLORA}: ${await floraHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${FLORA}: ${error}`); failed++; }
    }
    if (named(OPEN)) {
        try { console.log(`pass  ${OPEN}: ${await openSeaHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${OPEN}: ${error}`); failed++; }
    }
    if (named(DUSK)) {
        try { console.log(`pass  ${DUSK}: ${await duskHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${DUSK}: ${error}`); failed++; }
    }
    if (named(FOG)) {
        try { console.log(`pass  ${FOG}: ${await fogHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${FOG}: ${error}`); failed++; }
    }
    if (named(STARS)) {
        try { console.log(`pass  ${STARS}: ${await starsHold(server.url)}`); }
        catch (error) { console.log(`FAIL  ${STARS}: ${error}`); failed++; }
    }
    if (named(EARTH)) {
        try { console.log(`pass  ${EARTH}: ${await earthHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${EARTH}: ${error}`); failed++; }
    }
    if (named(MEADOW)) {
        try { console.log(`pass  ${MEADOW}: ${await meadowHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${MEADOW}: ${error}`); failed++; }
    }
    if (named(SHORE)) {
        try { console.log(`pass  ${SHORE}: ${await sandHolds(server.url, true)}`); }
        catch (error) { console.log(`FAIL  ${SHORE}: ${error}`); failed++; }
    }
    if (named(SAND)) {
        try { console.log(`pass  ${SAND}: ${await sandHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${SAND}: ${error}`); failed++; }
    }
    if (named(SOILS)) {
        try { console.log(`pass  ${SOILS}: ${await soilsHold(server.url)}`); }
        catch (error) { console.log(`FAIL  ${SOILS}: ${error}`); failed++; }
    }
    if (named(CLOTH)) {
        try { console.log(`pass  ${CLOTH}: ${await clothHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${CLOTH}: ${error}`); failed++; }
    }
    if (named(SOUND)) {
        try { console.log(`pass  ${SOUND}: ${await soundHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${SOUND}: ${error}`); failed++; }
    }
    if (named(PAGE)) {
        const o = await checkPage(server.url);
        console.log(`${o.pass ? 'pass' : 'FAIL'}  ${o.name}: ${o.detail}`);
        if (!o.pass) failed++;
    }
} finally {
    await server.close();
}
console.log(failed === 0 ? '\nAll checks passed.' : `\n${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
