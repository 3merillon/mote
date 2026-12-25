/** WHY: exercise actual browser activation. A synthetic key event can move the camera
 * but cannot unlock sound. Listen to the final output without a second speaker feed. */
import { openPage, ready } from './chrome.ts';

export async function soundHolds(url: string): Promise<string> {
    const page = await openPage(url + '?water=1', { width: 800, height: 500, testAudio: true });
    try {
        await ready(page, 90);
        await page.evaluate(`(() => {
            const connect = AudioNode.prototype.connect;
            window.outputs = 0;
            AudioNode.prototype.connect = function (...args) {
                if (args[0] === this.context.destination) {
                    window.outputs++;
                    window.meter = this.context.createAnalyser();
                    window.meter.fftSize = 4096;
                    connect.call(this, window.meter);
                }
                return connect.apply(this, args);
            };
        })()`);
        const sample = async (audible: boolean) => {
            await new Promise(done => setTimeout(done, 950));
            const result = await page.evaluate<{ outputs: number; peak: number; state?: string }>(`(() => {
                const data = new Float32Array(4096);
                window.meter?.getFloatTimeDomainData(data);
                return { outputs, peak: Math.max(...data.map(Math.abs)), state: window.meter?.context.state };
            })()`);
            if (result.outputs !== 1 || result.state !== 'running' || !(audible ? result.peak > 0.001 : result.peak < 0.00001)) {
                throw new Error(`expected ${audible ? 'sound' : 'silence'}, got ${JSON.stringify(result)}`);
            }
        };
        await page.press('H');
        await sample(true);
        await page.press('M');
        await sample(false);
        await page.press('M');
        await sample(true);
        await page.evaluate('mote.volume(0)');
        await sample(false);
        await page.evaluate('mote.volume(0.65)');
        await sample(true);
        await page.press('O');
        await sample(false);
        await page.press('R');
        await sample(true);
        if (page.trouble.length) throw new Error(page.trouble.join(', '));
        return 'one output, mute and volume recover, silent in orbit, audible on return';
    } finally { await page.close(); }
}
