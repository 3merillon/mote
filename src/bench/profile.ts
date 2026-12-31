/** Show the live flight and a local results preview. Copy only on request. */
import { called, type Keys } from '../keys.ts';
import { byId, letGo } from '../panel.ts';
import { measure, type Metrics, type RunContext } from './measure.ts';
import { browserTag, formatBenchTweet, gpuTag, type BenchResult } from './report.ts';
import { DURATION, ROUTE } from './route.ts';

interface BenchOptions { quick?: boolean; clean?: boolean }

export class BenchDialog {
    private readonly box = byId<HTMLDialogElement>('bench');
    private readonly bar = byId<HTMLProgressElement>('bench-bar');
    private readonly status = byId('bench-status');
    private readonly tweet = byId<HTMLTextAreaElement>('bench-tweet');
    private readonly copyBtn = byId<HTMLButtonElement>('bench-copy');
    private readonly details = byId<HTMLInputElement>('bench-details');
    private readonly ctx: RunContext;
    private readonly keys: Keys;
    private active: Promise<BenchResult | null> | null = null;
    private aborted = false;
    private clean = false;
    private metrics: Metrics | null = null;

    constructor(keys: Keys, ctx: RunContext) {
        this.keys = keys;
        this.ctx = ctx;
        const close = () => { this.aborted = true; this.box.close(); };
        for (const id of ['bench-shut', 'bench-cancel', 'bench-stop']) byId(id).addEventListener('click', close);
        this.box.addEventListener('cancel', event => { event.preventDefault(); close(); });
        this.box.addEventListener('keydown', e => {
            if (!this.active || keys.of(e.code) !== 'panel' || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
            e.preventDefault();
            this.clean = !this.clean;
            this.box.classList.toggle('clean', this.clean);
        });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && this.active) this.aborted = true;
        });
        byId('bench-again').addEventListener('click', () => { void this.openAndRun({ clean: this.clean }); });
        this.copyBtn.addEventListener('click', e => { letGo(e); void this.copy(); });
        this.details.addEventListener('change', () => this.preview());
    }

    openAndRun(options: BenchOptions = {}): Promise<BenchResult | null> {
        if (this.active) return this.active;
        document.exitPointerLock?.();
        this.clean = options.clean === true;
        this.aborted = false;
        this.details.checked = false;
        this.tweet.value = '';
        this.metrics = null;
        this.copyBtn.disabled = true;
        const key = called(this.keys.first('panel'));
        byId('bench-hint').textContent = key ? key + ' hides titles' : '';
        this.box.classList.add('flying');
        this.box.classList.toggle('clean', this.clean);
        this.bar.value = 0;
        this.box.classList.add('preparing');
        this.box.classList.remove('ending');
        this.box.style.setProperty('--brand', '0');
        this.shot = -1;
        if (!this.box.open) this.box.showModal();
        byId('bench-stop').focus({ preventScroll: true });
        this.active = this.run(options.quick === true).finally(() => { this.active = null; });
        return this.active;
    }

    private shot = -1;
    private show(i: number, time: number, speed: number): void {
        const shot = ROUTE[i]!;
        if (this.shot !== i) {
            this.shot = i;
            this.box.classList.remove('preparing');
            byId('bench-name').textContent = shot.name;
            byId('bench-take').textContent = '0' + (i + 1) + ' / 0' + ROUTE.length;
            byId('bench-hint').hidden = i !== 0;
            this.box.setAttribute('aria-labelledby', 'bench-name');
        }
        const final = i === ROUTE.length - 1, left = shot.seconds - time;
        const velocity = speed < 1000 ? Math.round(speed) + ' m/s' : (speed / 1000).toFixed(speed < 10000 ? 1 : 0) + ' km/s';
        const label = byId('bench-size');
        if (label.textContent !== velocity) label.textContent = velocity;
        this.bar.value = (ROUTE.slice(0, i).reduce((sum, s) => sum + s.seconds, 0) + time) / DURATION;
        this.box.classList.toggle('ending', final && left < 3.4);
        if (final && left < 1.35) {
            const k = 1 - left / 1.35;
            this.box.style.setProperty('--brand', String(k * k * (3 - 2 * k)));
        }
    }

    private async run(quick: boolean): Promise<BenchResult | null> {
        try {
            const metrics = await measure(this.ctx, quick, () => this.aborted || document.hidden || !this.box.open,
                (i, t, speed) => this.show(i, t, speed));
            if (!metrics) {
                this.status.textContent = 'Flight interrupted. Keep this tab visible and run again.';
                return null;
            }
            this.metrics = metrics;
            const clock = metrics.timed ? 'GPU' : 'Wall';
            byId('bench-mode').textContent = clock + ' fps';
            byId('bench-total').textContent = metrics.shown + ' fps';
            byId('bench-time').textContent = metrics.meanMs.toFixed(1) + ' ms';
            byId('bench-tail').textContent = metrics.p99Ms.toFixed(1) + ' ms';
            byId('bench-title').textContent = quick ? 'Quick check' : 'Flight report';
            byId('bench-rows').replaceChildren(...metrics.stages.map(stage => {
                const tr = document.createElement('tr');
                for (const value of [stage.name, stage.drawn + 'p', stage.fps, stage.p99Ms.toFixed(1) + ' ms']) {
                    const cell = tr.appendChild(document.createElement(tr.cells.length ? 'td' : 'th'));
                    cell.textContent = String(value);
                }
                return tr;
            }));
            byId('bench-method').textContent = (metrics.escapeFps && !quick
                ? 'Above 1,000 km/s the pullback averaged ' + metrics.escapeFps + ' ' + clock + ' fps. ' : '') +
                (metrics.cutMs === null ? '' : 'A cut was in the picture after ' + metrics.cutMs + ' ms on average. ') +
                (metrics.timed ? 'GPU timestamps' : 'Wall time to queue completion') +
                ' measure rendering work. Frame rate also depends on your display. Terrain GB counts the ground store.';
            return this.preview();
        } catch (error) {
            console.error('Flight interrupted', error);
            this.status.textContent = 'The flight could not finish. Check WebGPU and try again.';
            return null;
        } finally {
            this.box.classList.remove('flying', 'clean', 'preparing', 'ending');
            if (!this.metrics) byId('bench-title').textContent = 'Flight interrupted';
            this.box.setAttribute('aria-labelledby', 'bench-title');
            byId('bench-result').hidden = !this.metrics;
            this.copyBtn.disabled = !this.metrics;
            if (this.box.open) byId('bench-shut').focus({ preventScroll: true });
        }
    }

    private preview(): BenchResult | null {
        if (!this.metrics) return null;
        const details = this.details.checked;
        const base = { ...this.metrics, gpu: gpuTag(this.ctx.gpu.info, details), browser: browserTag(navigator.userAgent, details) };
        const tweet = formatBenchTweet(base);
        this.tweet.value = tweet;
        this.status.textContent = tweet.length + ' characters';
        return { ...base, tweet };
    }

    private async copy(): Promise<void> {
        const text = this.tweet.value;
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            this.status.textContent = 'Copied. Nothing was posted.';
        } catch {
            this.tweet.focus();
            this.tweet.select();
            this.status.textContent = 'Text selected. Press Ctrl+C or ⌘C to copy.';
        }
    }
}
