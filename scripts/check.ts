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
import { overcastHolds } from './overcast.ts';
import { coastHolds } from './coast.ts';
import { farHolds } from './far.ts';
import { floraHolds } from './flora.ts';
import { soundHolds } from './sound.ts';
import { serve } from './serve.ts';

interface Outcome { name: string; pass: boolean; detail: string }

const only = process.argv[2]?.toLowerCase();
const named = (name: string): boolean => !only || only.split('|').some((w) => name.toLowerCase().includes(w));

/** The page a visitor opens (index.html): behind its start-up screen until the ground is in, then the world and the panel,
 * which links to the source and the author and shuts to a circle by its title bar (a click or H) with the mark never
 * moving; its sections open and shut and that is kept; the eye stands on the sand; the frame rate in its corner has a switch; a key can be
 * changed on the list of keys; the item wheel hands out cloth; not a word in the console. */
const PAGE = 'The page starts on foot at the beach with an item wheel, behind its loading screen; its title bar shuts and opens the panel; its keys can be changed; the console stays silent';
async function checkPage(url: string): Promise<Outcome> {
    const began = Date.now();
    const page = await openPage(url);
    try {
        // As on a first visit, also in a browser that has been here before.
        await page.evaluate(`(() => { localStorage.removeItem('mote'); delete document.documentElement.dataset.ready; location.reload(); })()`);
        await new Promise((done) => { setTimeout(done, 300); });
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
            // What is printed on a key, asked of the browser itself.
            const layout = await navigator.keyboard?.getLayoutMap?.(), printed = (code) => (layout?.get(code) ?? code.replace('Key', '')).toUpperCase();
            // The hints on the start-up screen name keys of the table, by what is printed on them.
            const shown = window.mote.camera.keys, hints = [...at('loading').querySelectorAll('[data-keys]')];
            expect(hints.length >= 5 && hints.every((hint) => hint.textContent === hint.dataset.keys.split(' ').map((name) => printed(shown.keys(name)[0])).join('')),
                'the hints on the start-up screen name other keys: ' + hints.map((hint) => hint.textContent));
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
            // The walker waits for the bay to settle before taking the eye; what the panel shows follows every quarter of a second.
            const [walk, level, free] = ['walk', 'level', 'free'].map((way) => at('flight').querySelector('input[value="' + way + '"]'));
            let above = NaN;
            for (let i = 0; i < 60; i++) {
                above = Number(at('flight').textContent.match(/Above the ground([0-9.]+) m/)?.[1]);
                if (window.mote.camera.walking && above > 0 && walk?.checked) break;
                await new Promise((done) => setTimeout(done, 50));
            }
            expect(window.mote.camera.walking && walk?.checked, 'the eye does not walk at the start');
            expect(above > 1 && above < 3, 'the eye did not start near the ground: ' + above + ' m above it');
            // B: free flight, and back; whichever is chosen is kept for the next visit.
            const flies = () => window.mote.camera.flight + ' ' + JSON.parse(localStorage.getItem('mote')).flight.flies;
            key('KeyB');
            await new Promise((done) => setTimeout(done, 400));
            expect(free?.checked && flies() === 'free free', 'B did not bring free flight, or it was not kept: ' + flies());
            key('KeyB');
            expect(flies() === 'level level', 'B did not bring level flight back: ' + flies());
            key('KeyF');
            expect(window.mote.camera.walking, 'F did not bring the eye back to its feet');
            // Y and Z, as they are talked about: the key turns the light over at once, its switch says so, and it is kept.
            const { look } = window.mote.renderer, light = at('light');
            light.querySelector('summary').click();
            await new Promise((done) => setTimeout(done, 400));
            for (const [name, part, usual] of [['bands', 'bands', false], ['bounce', 'colouredBounce', true]]) {
                const code = shown.keys(name)[0], button = [...light.querySelectorAll('button')].find((b) => b.querySelector('kbd').textContent === printed(code));
                for (const on of [!usual, usual]) {
                    key(code);
                    expect(look[part] === on && button?.getAttribute('aria-checked') === String(on) && JSON.parse(localStorage.getItem('mote')).light[part] === on, code + ' did not set ' + part + ' to ' + on);
                }
            }
            light.querySelector('summary').click();
            // Numbers are shown, and passes timed, only while their section is open.
            const frames = (n) => new Promise((done) => { const next = () => (n-- > 0 ? requestAnimationFrame(next) : done()); next(); });
            const numbers = at('numbers');
            expect(!numbers.open && !window.mote.renderer.watch, 'the numbers are open at the start, or taken for nobody');
            numbers.querySelector('summary').click();
            await new Promise((done) => setTimeout(done, 400));
            expect(numbers.open && window.mote.renderer.watch && at('rows').children.length > 10, 'the section of the numbers did not open');
            const rate = [...numbers.querySelectorAll('button')].find((b) => b.textContent.startsWith('Frame rate'));
            rate?.click();
            expect(rate && !seen('rate') && rate.getAttribute('aria-checked') === 'false', 'the switch did not hide the frame rate');
            rate?.click();
            expect(rate && seen('rate') && rate.getAttribute('aria-checked') === 'true', 'the switch did not show the frame rate again');
            expect(JSON.parse(localStorage.getItem('mote')).open.numbers === true, 'it was not kept that the section is open');
            numbers.querySelector('summary').click();
            // The list of keys: P for the way forwards, which W was; then it moves the eye, and W does not. While the list is open nothing moves.
            const press = (code, type = 'keydown') => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
            const { camera } = window.mote;
            press('KeyK');
            expect(at('keys').open, 'K did not open the list of keys');
            press('KeyW');
            expect(camera.held.size === 0, 'keys move the eye under the list of keys');
            const cap = at('keys').querySelector('.key button');
            cap.click();
            press('Escape');
            expect(at('keys').open && cap.textContent === printed('KeyW'), 'Esc did not leave the key as it was');
            cap.click();
            press('KeyH');
            expect(cap.textContent === printed('KeyH') && at('keys-said').textContent.includes('Shut or open the panel') && open(true), 'H for forwards: ' + at('keys-said').textContent);
            press('KeyK');
            expect(!at('keys').open, 'K did not shut the list of keys');
            press('KeyH');
            expect(camera.held.has('KeyH') && open(true), 'H does not move the eye, or still shuts the panel');
            press('KeyH', 'keyup');
            press('KeyW');
            expect(open(false) && camera.held.size === 0, 'W, which came free, does not shut the panel');
            press('KeyW');
            expect(JSON.parse(localStorage.getItem('mote')).keys.panel[0] === 'KeyW', 'the keys were not kept');
            camera.keys.reset();
            await frames(2);
            button.click();
            const frame = () => new Promise(requestAnimationFrame);
            const { renderer } = mote;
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
            key('KeyJ');
            await frame();
            expect(!sea.enabled && renderer.cloth === cloth, 'water switch lost cloth');
            key('KeyJ');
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
const OVERCAST = 'Under a closed sky the light is grey, comes from all sides and throws no shadow of a sun';
const COAST = 'Seen from high up the sea knows the coast as finely as the ground does';
const FOG = 'Fog lies in the valley at sunrise, not on the hills nor in the desert, and is gone by day';
const STARS = 'The stars stand where they truly stand, behind the ground, and not by day';
const EARTH = 'The real Earth has its cities, seas, sand and ice where they are';
/** What a visitor may press while waiting. Most keys wait too; the few that the start-up screen names work at once (`EARLY`, src/panel.ts). */
const BEHIND = 'Keys pressed behind the loading screen neither hold it up nor do anything odd afterwards';
async function checkBehind(url: string): Promise<Outcome> {
    const page = await openPage(url), wrong: string[] = [], said: string[] = [];
    // One key after the other, down and up, from when the page listens until it is ready. The start-up screen gives up on ground that does not come after 30 s.
    const start = async (words: string, codes: readonly string[], over: boolean): Promise<void> => {
        let began = 0;
        for (let n = 0; ; n++) {
            const press = over || n < codes.length ? `for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { code: '${codes[n % codes.length]}', bubbles: true, cancelable: true }));` : '';
            const state = await page.evaluate<string>(`(() => {
                const { ready } = document.documentElement.dataset;
                if (ready) return ready;
                if (!document.getElementById('controls')?.children.length) return 'early';
                ${press}
                return '';
            })()`).catch(() => 'early');
            if (state === 'early') n = -1; else if (began === 0) began = Date.now();
            if (state === 'true' || state === 'failed' || (began > 0 && Date.now() - began > 60_000)) break;
            await new Promise((done) => { setTimeout(done, 60); });
        }
        const seconds = (Date.now() - began) / 1000;
        said.push(`${words}: gone after ${seconds.toFixed(1)} s`);
        if (began === 0 || seconds > 28) wrong.push(`${words}: the loading screen stayed for ${seconds.toFixed(1)} s`);
    };
    try {
        await start('O and the two for the light', ['KeyO', 'KeyY', 'KeyZ'], false);
        wrong.push(...await page.evaluate<string[]>(`(() => {
            const { camera, renderer: { look } } = window.mote, far = Math.hypot(...camera.eye) / 6371000;
            const good = far > 2 && !camera.walking && look.bands && !look.colouredBounce && document.getElementById('panel').classList.contains('shut');
            localStorage.removeItem('mote');
            delete document.documentElement.dataset.ready;
            document.getElementById('controls').remove();       // so that nothing is pressed any more before the new page is there
            location.reload();
            return good ? [] : ['after O, Y and Z the eye is ' + far.toFixed(2) + ' times as far from the middle as the ground, twelve bands ' + look.bands + ', coloured light ' + look.colouredBounce];
        })()`));
        await start('all the others, over and over', ['Escape', 'KeyF', 'Space', 'KeyH', 'KeyB', 'KeyT', 'KeyR', 'KeyX', 'KeyW', 'KeyC', 'KeyK', 'KeyK'], true);
        wrong.push(...await page.evaluate<string[]>(`(async () => {
            const wrong = [], { camera, renderer: { look }, walker, time } = window.mote, hours = time();
            const list = document.getElementById('keys'), shut = document.getElementById('panel').classList.contains('shut');
            if (list.open) list.close();
            for (let i = 0; i < 80 && !(walker.clearance > 1 && walker.clearance < 3); i++) await new Promise((done) => setTimeout(done, 50));
            if (!camera.walking || camera.flight !== 'level' || !(walker.clearance > 1 && walker.clearance < 3)) wrong.push('the eye does not stand on the ground: ' + camera.flight + ', on foot ' + camera.walking + ', ' + walker.clearance + ' m up');
            if (!shut || !look.shadows || time() !== hours || camera.held.size) wrong.push('panel shut ' + shut + ', shadows ' + look.shadows + ', the day runs ' + (time() !== hours) + ', keys held ' + [...camera.held]);
            localStorage.removeItem('mote');
            return wrong;
        })()`));
        wrong.push(...page.trouble.map((text) => `the browser said: ${text}`));
        return { name: BEHIND, pass: wrong.length === 0, detail: [...wrong, ...said].join('; ') };
    } catch (error) {
        return { name: BEHIND, pass: false, detail: error instanceof Error ? error.message : String(error) };
    } finally {
        await page.close();
    }
}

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
    if (ran === 0 && !named(PAGE) && !named(BEHIND) && !named(SOUND) && !named(CLOTH) && !named(SAND) && !named(SOILS) && !named(SHORE) && !named(TREES) && !named(MEADOW) && !named(ATLAS) && !named(CLOUDS) && !named(APART) && !named(FAR) && !named(FLORA) && !named(DUSK) && !named(OPEN) && !named(FOG) && !named(OVERCAST) && !named(COAST) && !named(STARS) && !named(EARTH)) { console.log('FAIL  no check ran'); failed++; }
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
    if (named(OVERCAST)) {
        try { console.log(`pass  ${OVERCAST}: ${await overcastHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${OVERCAST}: ${error}`); failed++; }
    }
    if (named(COAST)) {
        try { console.log(`pass  ${COAST}: ${await coastHolds(server.url)}`); }
        catch (error) { console.log(`FAIL  ${COAST}: ${error}`); failed++; }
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
    for (const [name, run] of [[PAGE, checkPage], [BEHIND, checkBehind]] as const) {
        if (!named(name)) continue;
        const o = await run(server.url);
        console.log(`${o.pass ? 'pass' : 'FAIL'}  ${o.name}: ${o.detail}`);
        if (!o.pass) failed++;
    }
} finally {
    await server.close();
}
console.log(failed === 0 ? '\nAll checks passed.' : `\n${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
