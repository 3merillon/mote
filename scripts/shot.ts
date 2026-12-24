/**
 * WHY: a picture of the page without opening it. Usage:
 *   node scripts/shot.ts scratch/out.png "?splats=5" "window.mote.camera.look([0,2,-9],[0,2,0])"
 */
import { openPage, ready } from './chrome.ts';
import { serve } from './serve.ts';

const [file = 'scratch/shot.png', query = '', script = ''] = process.argv.slice(2);
const server = await serve();
try {
    const page = await openPage(`${server.url}${query}`, { width: 1920, height: 1080 });
    try {
        await ready(page);
        await page.evaluate('document.getElementById("numbers").open = true');       // they are printed below
        if (script) await page.evaluate(`(async () => { ${script} })()`);
        await new Promise((done) => { setTimeout(done, Number(process.env.WAIT ?? 1500)); });
        await page.screenshot(file);
        console.log(`${file}\n${await page.evaluate<string>('document.getElementById("rows").innerText')}`);
        for (const text of page.trouble) console.log(`the browser said: ${text}`);
    } finally {
        await page.close();
    }
} finally {
    await server.close();
}
process.exit(0);
