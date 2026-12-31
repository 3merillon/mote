/**
 * WHY: a visit begins with whole ground, unless somebody switched on that their world is saved. Only a page that is opened again and again can tell: dug and opened again, saved and opened again, and what the switch does to a world
 * that was saved before. And a saved world must never be lost to a page that does not know of it: one that is still open from yesterday, one in which somebody only looked at a show, or one that is older than what is written.
 */
import { openPage, ready, type Page } from './chrome.ts';

export const KEPT = 'What is dug is gone at the next visit, and there again if the world is saved';
export const SAFE = 'A saved world is lost to no page that does not know of it, and not by leaving at once';

/** Digs a ball where the eye looks down, and says how many changes there are once it is written down, if it is. */
const DIG = `(async () => {
    const { edits, camera } = window.mote, long = Math.hypot(...camera.eye);
    edits.add([{ at: camera.eye.map((v) => v * (1 - 3 / long)), radius: 1 }]);
    await new Promise((done) => setTimeout(done, 1500));
    return edits.count;
})()`;
const COUNT = `(async () => { await new Promise((done) => setTimeout(done, 1500)); return window.mote.edits.count; })()`;
const SWITCH = `[...document.querySelectorAll('#panel [role=switch]')].find((b) => b.textContent.includes('Save this world'))`;
const WHOLE = `[...document.querySelectorAll('#panel button')].find((b) => b.textContent.includes('Make the world whole again'))`;
const NOTE = `document.getElementById('card-note').textContent`;
/** Asks the store: \`does\` is given the shelf, and a request. */
const store = (mode: string, does: string, then: string): string => `new Promise((done, fail) => {
    const asked = indexedDB.open('mote', 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore('ground');
    asked.onerror = () => fail(asked.error);
    asked.onsuccess = () => {
        const all = asked.result.transaction('ground', '${mode}'), got = ${does.replace('shelf', "all.objectStore('ground')")};
        all.oncomplete = () => { asked.result.close(); done(${then}); };
    };
})`;
/** Shapes in the store, over all its parts: src/world/edit-store.ts. */
const WRITTEN = store('readonly', `shelf.getAll()`, 'got.result.reduce((n, it) => n + ((it.bytes ?? it).byteLength ?? 0) / 48, 0)');
const LATER = store('readwrite', `shelf.put({ version: 2, bytes: new ArrayBuffer(480), pieces: [] }, 'edits')`, '1');

interface Outcome { name: string; pass: boolean; detail: string }
interface Visits { page: Page; again(first?: boolean): Promise<void>; expect(words: string, code: string, is: unknown): Promise<void> }

async function visits(url: string, name: string, goes: (v: Visits) => Promise<string>): Promise<Outcome> {
    const page = await openPage(url), wrong: string[] = [];
    const again = async (first = false): Promise<void> => {
        await page.evaluate(`(() => { ${first ? "localStorage.removeItem('mote');" : ''} delete document.documentElement.dataset.ready; location.reload(); })()`);
        await new Promise((done) => { setTimeout(done, 300); });
        await ready(page, 120);
    };
    const expect = async (words: string, code: string, is: unknown): Promise<void> => {
        const got = await page.evaluate<unknown>(code);
        if (got !== is) wrong.push(`${words}: ${String(got)}, not ${String(is)}`);
    };
    try {
        await again(true);
        const said = await goes({ page, again, expect });
        wrong.push(...page.trouble.map((text) => `the browser said: ${text}`));
        return { name, pass: wrong.length === 0, detail: wrong.length ? wrong.join('; ') : said };
    } catch (error) {
        return { name, pass: false, detail: [...wrong, error instanceof Error ? error.message : String(error)].join('; ') };
    } finally {
        await page.evaluate(`localStorage.removeItem('mote')`).catch(() => undefined);
        await page.close();
    }
}

export const checkKept = (url: string): Promise<Outcome> => visits(url, KEPT, async ({ page, again, expect }) => {
    const before = await page.evaluate<number>(WRITTEN);
    await expect('on a first visit saving is', `${SWITCH}?.ariaChecked`, 'false');
    await expect('changes after a dig', DIG, 1);
    await expect('written down though nobody asked', WRITTEN, before);
    await again();
    await expect('changes at the next visit', COUNT, 0);
    await expect('changes after another dig', DIG, 1);
    await page.evaluate(`${SWITCH}.click()`);
    await expect('changes after switching saving on', COUNT, 1);
    await expect('written down with saving on', WRITTEN, 1);
    await again();
    await expect('changes at the next visit of a saved world', COUNT, 1);
    await page.evaluate(`${SWITCH}.click()`);
    await again();
    await expect('changes after saving was switched off', COUNT, 0);
    await page.evaluate(`${SWITCH}.click()`);
    await expect('changes when saving is switched on over untouched ground', COUNT, 1);
    return 'five visits';
});

/** So many shapes at once, far from the eye: more than the browser hands to its store in one small piece. */
const MANY = 1500;
const WAIT = `const wait = (ms) => new Promise((done) => setTimeout(done, ms)), until = async (is) => { for (let k = 0; !is(); k++) { if (k > 600) throw new Error('it never came: ' + is); await wait(50); } };`;

export const checkSafe = (url: string): Promise<Outcome> => visits(url, SAFE, async ({ page, again, expect }) => {
    await page.evaluate(`${SWITCH}.click()`);
    // In the very frame in which it comes into the picture somebody loads the page again.
    await page.evaluate(`(async () => { ${WAIT}
        const { edits, camera } = window.mote, eye = camera.eye;
        await wait(500);
        edits.add(Array.from({ length: ${MANY} }, (_, k) => ({ at: [eye[0] - 40, eye[1] + 3 * (k % 50), eye[2] + 3 * Math.floor(k / 50)], radius: 1 })));
        while (edits.busy) await new Promise(requestAnimationFrame);
    })()`);
    await again();
    await expect('changes after loading again at once', COUNT, MANY);

    // Another page of the same world.
    await page.evaluate(`(async () => { ${WAIT}
        const frame = Object.assign(document.createElement('iframe'), { width: 480, height: 320, src: location.pathname + '?room=0.3' });
        frame.style = 'position: absolute; left: 0; top: 0';
        document.body.append(frame);
        await until(() => frame.contentDocument?.documentElement.dataset.ready === 'true');
        window.other = frame.contentWindow;
    })()`);
    await expect('changes in another page', `window.other.mote.edits.count`, MANY);
    await expect('changes after one more here', DIG, MANY + 1);
    await expect('written down by it', WRITTEN, MANY + 1);
    await expect('what the other page says of that', `(async () => { ${WAIT} await wait(600); return window.other.${NOTE}.includes('Another tab has saved'); })()`, true);
    await page.evaluate(`(async () => { ${WAIT} window.other.mote.world('bits'); await wait(1000); await window.other.mote.wreck('none'); await wait(1200); })()`);
    await expect('written down after the other page looked at a test world', WRITTEN, MANY + 1);
    await page.evaluate(`(async () => { ${WAIT} const { edits, camera } = window.other.mote; edits.add([{ at: camera.eye.map((v) => 0.999999 * v), radius: 1 }]); await wait(1500); document.querySelector('iframe').remove(); })()`);
    await expect('written down after somebody dug in the other page', WRITTEN, MANY + 1);

    // Saving is off, and somebody has dug something else before they switch it on: only they can say which of the two goes.
    await page.evaluate(`${SWITCH}.click()`);
    await again();
    await expect('changes with saving off', DIG, 1);
    const asks = `(async () => { ${WAIT} ${SWITCH}.click(); await wait(800); const { open } = document.getElementById('confirm'); return open + ' ' + ${SWITCH}.ariaChecked; })()`;
    await expect('it asks before it replaces a saved world, and is on', asks, 'true false');
    await page.evaluate(`document.getElementById('confirm-cancel').click()`);
    await expect('written down after saying no', WRITTEN, MANY + 1);
    await expect('it asks a second time, and is on', asks, 'true false');
    await page.evaluate(`document.getElementById('confirm-ok').click()`);
    await expect('changes after saying yes', COUNT, 1);
    await expect('written down after saying yes', WRITTEN, 1);
    await expect('off and on again it is the same world, and it asks', `(async () => { ${SWITCH}.click(); return ${asks}; })()`, 'false true');

    // What a show has done is nobody's own, and neither is a test world.
    await page.evaluate(`${SWITCH}.click()`);
    await again();
    await page.evaluate(`(async () => { ${WAIT} const { edits, camera } = window.mote; edits.add([{ at: camera.eye.map((v) => 0.999999 * v), radius: 3, passing: true }]); await until(() => !edits.busy); ${SWITCH}.click(); })()`);
    await expect('changes when saving is switched on after a show', COUNT, 1);
    await expect('written down after that', WRITTEN, 1);
    await page.evaluate(`(async () => { ${WAIT} ${SWITCH}.click(); window.mote.world('bits'); await wait(500); ${SWITCH}.click(); await wait(500); await window.mote.wreck('none'); })()`);
    await expect('changes after a test world in which saving was switched on', COUNT, 1);
    await expect('written down after it', WRITTEN, 1);

    // Whoever makes the world whole and says yes to that finds it whole, whether or not anything is saved now.
    await page.evaluate(`(async () => { ${WAIT} ${SWITCH}.click(); await wait(300); ${WHOLE}.click(); await wait(100); document.getElementById('confirm-ok').click(); await wait(800); })()`);
    await expect('written down after the world was made whole with saving off', WRITTEN, 0);
    // And what a later version of the page has written is left alone.
    await page.evaluate(LATER);
    await expect('changes', DIG, 1);
    await page.evaluate(`${SWITCH}.click()`);
    await expect('changes over a world that this version cannot read', DIG, 2);
    await expect('and that world is', WRITTEN, 10);
    return `four visits, two pages at once, ${MANY} changes saved while the page went`;
});
