/**
 * WHY: the first thing a visitor sees. A start takes seconds: the card is asked, the shader modules and
 * programs are compiled, and the first ground is made. So the page says which of those is happening and how far it
 * has come, instead of staying black. When mote cannot run, the page about it (index.html) says why in plain words.
 */
import { NoGpu } from './gpu/device.ts';
import { compiling } from './gpu/programs.ts';
import { called, type ActionName, type Keys } from './keys.ts';
import { byId } from './panel.ts';

type Step = 'card' | 'shaders' | 'ground';

/** Where each step starts and ends on the bar. Shaders and ground overlap on start-up. */
const SPANS: Readonly<Record<Step, readonly [number, number]>> = { card: [0, 0.04], shaders: [0.04, 0.45], ground: [0.45, 1] };
const SAID: Readonly<Record<Step, string>> = {
    card: 'Checking the graphics card', shaders: 'Compiling shaders', ground: 'Building the first ground',
};
/** Shader modules and programs a start on the ground asks for (`compiling`), counted once. It only paces the bar. */
const options = new URLSearchParams(location.search);
const PROGRAMS = options.get('scene') === 'marbles' ? 46 : 157 + (options.get('sdfCache') === '1' ? 7 : 0) + (options.get('world') === 'classic' ? 0 : 46) + (options.get('kelpSamples') === '4' ? 1 : 0);

export class Loading {
    private readonly root = byId('loading');
    private readonly bar = byId<HTMLProgressElement>('bar');
    private readonly said = byId('said');
    private step: Step = 'card';
    private raf = 0;
    private lastDraw = 0;

    /** The hints name keys (`data-keys`): each gets what is printed on the one that does it now. What has no key any more is not hinted at. */
    name(keys: Keys): void {
        for (const cap of this.root.querySelectorAll<HTMLElement>('[data-keys]')) {
            const caps = (cap.dataset.keys!.split(' ') as ActionName[]).map((name) => called(keys.first(name))).filter(Boolean);
            cap.textContent = caps.join(caps.every((text) => text.length === 1) ? '' : ' ');
            cap.parentElement!.hidden = caps.length === 0;
        }
    }

    /** Moves on to `step`, marking those before it done. */
    begin(step: Step, detail = ''): void {
        if (this.step === 'shaders' && compiling.asked > 0) this.detail('shaders', `${compiling.made} of ${compiling.asked}`);
        this.step = step;
        const order = Object.keys(SPANS);
        for (const item of this.root.querySelectorAll<HTMLLIElement>('#steps li')) {
            const at = order.indexOf(item.dataset.step!) - order.indexOf(step);
            item.dataset.state = at < 0 ? 'done' : at === 0 ? 'now' : 'later';
        }
        this.said.textContent = SAID[step];
        this.detail(step, detail);
        this.share(0);
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        if (step === 'shaders' || step === 'ground') {
            const tick = (now: number): void => {
                if (now - this.lastDraw >= 60) {
                    this.lastDraw = now;
                    const total = Math.max(PROGRAMS, compiling.asked);
                    if (compiling.asked > 0) this.detail('shaders', `${compiling.made} of ${total}`);
                    if (this.step === 'shaders') this.share(compiling.made / total);
                }
                this.raf = requestAnimationFrame(tick);
            };
            this.raf = requestAnimationFrame(tick);
        }
    }

    /** How far the current step has come, 0 to 1. The bar never goes back. */
    share(done: number): void {
        const [from, to] = SPANS[this.step];
        this.bar.value = Math.max(this.bar.value, from + (to - from) * Math.min(1, Math.max(0, done)));
    }

    /** A few words beside a step. */
    detail(step: Step, text: string): void {
        const output = this.root.querySelector<HTMLOutputElement>(`#steps li[data-step="${step}"] output`);
        if (output && output.value !== text) output.value = text;
    }

    /** Fades the screen out over the world, which is drawn by now. */
    async finish(): Promise<void> {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        if (compiling.asked > 0) this.detail('shaders', `${compiling.made} of ${compiling.asked}`);
        this.bar.value = 1;
        this.said.textContent = 'Ready';
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.root.classList.add('leaving');
        if (!reduced) await new Promise((done) => { setTimeout(done, 300); });
        this.root.hidden = true;
    }

    /** Shows why mote cannot run: the page about it for a browser or card that cannot, plain words for anything else. */
    fail(error: unknown): void {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        const root = document.documentElement;
        const why = byId('why');
        if (error instanceof NoGpu) {
            root.classList.add('cannot');
            why.textContent = error.message;
            why.hidden = false;
            byId('smaller').hidden = !error.roomy;
            return;
        }
        this.root.hidden = true;
        const message = error instanceof Error ? error.message : String(error);
        const box = byId('trouble');
        box.textContent = `mote could not start: ${message}\n\nReloading the page may help. If it does not, the source and issues are at https://github.com/3merillon/mote`;
        box.hidden = false;
    }
}
