/**
 * WHY: opens a page in the installed Chrome, without a window, on the real graphics card, so checks and
 * timings run in exactly what the owner uses. Talks to it over the DevTools protocol; no packages.
 *
 * Adapted from a harness in the author's other projects. It starts Chrome with no unsafe
 * switches: if a feature needs one, the check must fail, because the owner's browser would too.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface Page {
    /** Runs an expression in the page and returns its value; promises are awaited. */
    evaluate<T>(expression: string, timeoutMs?: number): Promise<T>;
    /** Real pointer events for testing capture, dragging and release. */
    pointer(type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number, button?: 'left' | 'right'): Promise<void>;
    press(key: string): Promise<void>;
    screenshot(file: string): Promise<void>;
    /** Uncaught errors and error messages the page has produced. */
    readonly trouble: string[];
    close(): Promise<void>;
}

export interface PageOptions {
    readonly width?: number;
    readonly height?: number;
    /** Exact pass times instead of steps of 0.1 ms. Only for measuring. */
    readonly exactTimes?: boolean;
    /** Keep the audio test in the foreground for gesture handling and silence the speakers. */
    readonly testAudio?: boolean;
}

function findChrome(): string {
    const places = [
        ...(process.env.CHROME ? [process.env.CHROME] : []),        // a Chrome installed somewhere else
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        `${process.env.LOCALAPPDATA ?? ''}/Google/Chrome/Application/chrome.exe`,
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ];
    const found = places.find((p) => fs.existsSync(p));
    if (!found) throw new Error('No Chrome or Edge found on this computer.');
    return found;
}

type Json = Record<string, unknown>;

class DevTools {
    onEvent: (method: string, params: Json) => void = () => undefined;
    private readonly socket: WebSocket;
    private readonly waiting = new Map<number, { done: (value: Json) => void; fail: (error: Error) => void }>();
    private next = 1;

    private constructor(socket: WebSocket) {
        this.socket = socket;
        socket.addEventListener('message', (event) => {
            const message = JSON.parse(String(event.data)) as { id?: number; method?: string; params?: Json; result?: Json; error?: { message: string } };
            if (message.id === undefined) { this.onEvent(message.method ?? '', message.params ?? {}); return; }
            const entry = this.waiting.get(message.id);
            this.waiting.delete(message.id);
            if (message.error) entry?.fail(new Error(message.error.message));
            else entry?.done(message.result ?? {});
        });
        socket.addEventListener('close', () => {
            for (const entry of this.waiting.values()) entry.fail(new Error('Chrome closed the connection'));
            this.waiting.clear();
        });
    }

    static async connect(url: string): Promise<DevTools> {
        const socket = new WebSocket(url);
        await new Promise<void>((done, fail) => {
            socket.addEventListener('open', () => done(), { once: true });
            socket.addEventListener('error', () => fail(new Error('could not reach Chrome')), { once: true });
        });
        return new DevTools(socket);
    }

    send(method: string, params: Json = {}, timeoutMs = 60_000): Promise<Json> {
        const id = this.next++;
        return new Promise((done, fail) => {
            const timer = setTimeout(() => { this.waiting.delete(id); fail(new Error(`${method} took over ${timeoutMs / 1000} s`)); }, timeoutMs);
            this.waiting.set(id, {
                done: (value) => { clearTimeout(timer); done(value); },
                fail: (error) => { clearTimeout(timer); fail(error); },
            });
            this.socket.send(JSON.stringify({ id, method, params }));
        });
    }

    close(): void { this.socket.close(); }
}

const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

export async function openPage(url: string, options: PageOptions = {}): Promise<Page> {
    const { width = 1280, height = 720 } = options;
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mote-chrome-'));
    const chrome = spawn(findChrome(), [
        '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${home}`,
        '--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
        '--force_high_performance_gpu', `--window-size=${width},${height}`, '--hide-scrollbars',
        '--no-first-run', '--no-default-browser-check', '--disable-extensions',
        ...(options.testAudio ? ['--mute-audio'] : []),
        ...(options.exactTimes ? ['--enable-webgpu-developer-features'] : []),
        'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });

    const stop = async (): Promise<void> => {
        const gone = new Promise<void>((done) => { chrome.once('exit', () => done()); });
        if (chrome.exitCode === null) { chrome.kill(); await Promise.race([gone, pause(4000)]); }
        fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
    };

    try {
        const address = await new Promise<string>((done, fail) => {
            let text = '';
            const timer = setTimeout(() => fail(new Error('Chrome did not start within 30 s')), 30_000);
            chrome.stderr.on('data', (chunk: Buffer) => {
                text += String(chunk);
                const hit = /ws:\/\/([^/\s]+)/.exec(text);
                if (hit) { clearTimeout(timer); done(hit[1]!); }
            });
            chrome.once('exit', (code) => { clearTimeout(timer); fail(new Error(`Chrome stopped at once (code ${code})`)); });
        });
        const targets = await (await fetch(`http://${address}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
        const target = targets.find((t) => t.type === 'page');
        if (!target) throw new Error('Chrome opened no page');
        const tools = await DevTools.connect(target.webSocketDebuggerUrl);

        const trouble: string[] = [];
        tools.onEvent = (method, params) => {
            if (method === 'Runtime.exceptionThrown') {
                const details = params.exceptionDetails as { text: string; exception?: { description?: string } };
                trouble.push(details.exception?.description ?? details.text);
            } else if (method === 'Runtime.consoleAPICalled') {
                // The console stays silent: a log is trouble as much as an error is. The dev server's own client says
                // where it connects, in debug; a built page has no such client.
                const said = (params.args as { value?: unknown; description?: string }[]).map((a) => String(a.value ?? a.description)).join(' ');
                if (params.type !== 'debug' || !said.startsWith('[vite]')) trouble.push(params.type === 'error' ? said : `console.${String(params.type)}: ${said}`);
            } else if (method === 'Log.entryAdded') {
                const entry = params.entry as { level: string; text: string };
                // WebGPU's own complaints arrive here and nowhere else.
                if (entry.level === 'error' || entry.level === 'warning') trouble.push(entry.text);
            }
        };
        await tools.send('Runtime.enable');
        await tools.send('Log.enable');
        await tools.send('Page.enable');
        if (options.testAudio) await tools.send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await tools.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await tools.send('Page.navigate', { url });

        const evaluate = async <T>(expression: string, timeoutMs = 120_000): Promise<T> => {
            const answer = await tools.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs) as {
                result?: { value?: T }; exceptionDetails?: { text: string; exception?: { description?: string } };
            };
            if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
            return answer.result?.value as T;
        };
        return {
            trouble, evaluate,
            pointer: async (type, x, y, button = 'left') => {
                await tools.send('Input.dispatchMouseEvent', { type, x, y, button,
                    buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2, clickCount: 1 });
            },
            press: async key => {
                const code = /^\d$/.test(key) ? 'Digit' + key : 'Key' + key.toUpperCase();
                for (const type of ['keyDown', 'keyUp']) {
                    await tools.send('Input.dispatchKeyEvent', { type, key: key.toLowerCase(), code });
                }
            },
            screenshot: async (file) => {
                const shot = await tools.send('Page.captureScreenshot', { format: 'png' }) as { data: string };
                fs.mkdirSync(path.dirname(file), { recursive: true });
                fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
            },
            close: async () => { tools.close(); await stop(); },
        };
    } catch (error) {
        await stop();
        throw error;
    }
}

/** Waits until the page says it is ready. Fails with the page's own words if it could not start. */
export async function ready(page: Page, seconds = 60): Promise<void> {
    for (let i = 0; i < seconds * 5; i++) {
        const state = await page.evaluate<string | null>('document.documentElement?.dataset?.ready ?? null').catch(() => null);
        if (state === 'true') return;
        if (state === 'failed') throw new Error(await page.evaluate<string>('document.getElementById("trouble")?.textContent ?? "the page failed"'));
        await pause(200);
    }
    throw new Error(`the page was not ready after ${seconds} s${page.trouble.length ? `: ${page.trouble[0]}` : ''}`);
}
