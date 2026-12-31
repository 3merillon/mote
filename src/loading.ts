/**
 * WHY: show progress while the card is selected, programs are compiled and terrain comes into view. Show how
 * far it has come, instead of jumping between totals or staying black. When mote cannot run, the page about it (index.html)
 * says why in plain words.
 */
import { NoGpu } from './gpu/device.ts';
import { PURPOSES, compiling } from './gpu/programs.ts';
import { called, type ActionName, type Keys } from './keys.ts';
import { byId } from './panel.ts';

export type Step = 'card' | 'shaders' | 'ground';

const ORDER: readonly Step[] = ['card', 'shaders', 'ground'];

/** Ground building overlaps shader compilation. */
const SPANS: Readonly<Record<Step, readonly [number, number]>> = {
    card: [0, 0.04],
    shaders: [0.04, 0.88],
    ground: [0.88, 1],
};
const SAID: Readonly<Record<Step, string>> = {
    card: 'Checking the graphics card',
    shaders: 'Compiling shaders',
    ground: 'Building the first ground',
};

/** So many of the programs the browser is at are named. */
const NAMED = 3;
function said(item: HTMLLIElement, text: string): void {
    const output = item.querySelector('output')!;
    if (output.value !== text) output.value = text;
}

export class Loading {
    private readonly root = byId('loading');
    private readonly bar = byId<HTMLProgressElement>('bar');
    private readonly said = byId('said');
    private readonly now = byId('compiling');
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
    begin(step: Step, detail?: string): void {
        this.step = step;
        const here = ORDER.indexOf(step);
        for (const item of this.root.querySelectorAll<HTMLLIElement>('#steps li[data-step]')) {
            const at = ORDER.indexOf(item.dataset.step as Step) - here;
            item.dataset.state = at < 0 ? 'done' : at === 0 ? 'now' : 'later';
        }
        this.said.textContent = SAID[step];
        if (detail !== undefined) this.detail(step, detail);
        this.share(0);
        this.programs();
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        if (step !== 'card') {
            const tick = (now: number): void => {
                if (now - this.lastDraw >= 60) {
                    this.lastDraw = now;
                    this.programs();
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

    /** What is compiled for what, how far that is, and what the browser is at. All of it is asked for in one breath, so the bar knows the whole of it from the start. */
    private programs(): void {
        let weight = 0, done = 0;
        for (const purpose of PURPOSES) {
            const count = compiling[purpose], item = this.root.querySelector<HTMLLIElement>(`#steps li[data-purpose="${purpose}"]`)!;
            weight += count.weight;
            done += count.done;
            item.dataset.state = count.asked === 0 ? 'later' : count.made < count.asked ? 'now' : 'done';
            if (count.asked > 0) said(item, `${count.made} of ${count.asked}`);
        }
        if (this.step === 'shaders' && weight > 0) this.share(done / weight);
        const names = [...compiling.now], text = names.slice(0, NAMED).join(', ') + (names.length > NAMED ? ` and ${names.length - NAMED} more` : '');
        if (this.now.textContent !== text) this.now.textContent = text;
    }

    /** A few words beside a step. */
    detail(step: Step, text: string): void {
        const item = this.root.querySelector<HTMLLIElement>(`#steps li[data-step="${step}"]`);
        if (item) said(item, text);
    }

    /** Fades the screen out over the world, which is drawn by now. */
    async finish(): Promise<void> {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.programs();
        for (const item of this.root.querySelectorAll<HTMLLIElement>('#steps li')) {
            if (!item.hidden) item.dataset.state = 'done';
        }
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
