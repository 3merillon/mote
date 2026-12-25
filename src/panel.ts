/**
 * WHY: the numbers and switches on the page. Every key has a button that does the same, so nothing
 * depends on knowing the keys. The title bar is one button: a click (or H) shuts the panel down to a circle that holds
 * only the mark, and the circle opens it out again. The mark never moves, so it is always where the hand left it; while
 * the panel is shut nothing is measured for it. The frame rate is apart, plain text in a corner, with its own switch (V).
 */
export const byId = <T extends HTMLElement>(id: string): T => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`the page has no #${id}`);
    return element as T;
};

export interface Control {
    readonly label: string;
    /** Empty where every letter is taken: then the button is all there is. */
    readonly key: string;
    /** A switch reports its state; a plain action returns nothing. */
    readonly state?: () => boolean;
    readonly act: () => void;
}

/** A value to drag. */
export interface Slide {
    readonly label: string;
    readonly least: number;
    readonly most: number;
    readonly step: number;
    readonly value: () => number;
    readonly said: () => string;
    readonly set: (value: number) => void;
}

export class Panel {
    private readonly root = byId('panel');
    private readonly toggler = byId<HTMLButtonElement>('toggle');
    /** What the circle covers when shut: out of reach of the keyboard and of screen readers then. */
    private readonly inside = [byId('panel-body'), byId('links')];
    private readonly rateText = byId<HTMLOutputElement>('rate');
    private readonly rows = byId('rows');
    private readonly cells = new Map<string, HTMLTableCellElement>();
    private readonly buttons: { control: Control; button: HTMLButtonElement }[] = [];
    private readonly sliders: { slide: Slide; input: HTMLInputElement; said: HTMLOutputElement }[] = [];
    private open = true;
    /** Whether the start-up screen has gone and the panel been shown once. */
    private shown = false;
    private rateShown = true;

    constructor(stageControls: readonly Control[], slides: readonly Slide[] = []) {
        const controls: readonly Control[] = [...stageControls, {
            label: 'Frame rate in the corner', key: 'V', state: () => this.rateShown,
            act: () => { this.rateShown = !this.rateShown; this.place(); },
        }];
        const box = byId('controls');
        // At the coast the meters alone can fill a short screen. Keep the wave sliders in reach.
        const ranges = slides.length > 1 ? document.createElement('div') : box;
        if (ranges !== box) {
            ranges.className = 'controls';
            byId('panel-body').prepend(ranges);
        }
        for (const slide of slides) {
            const label = document.createElement('label');
            const said = document.createElement('output');
            const input = document.createElement('input');
            input.type = 'range';
            Object.assign(input, { min: String(slide.least), max: String(slide.most), step: String(slide.step) });
            label.append(slide.label, said, input);
            input.addEventListener('input', () => { slide.set(input.valueAsNumber); this.follow(); });
            ranges.append(label);
            this.sliders.push({ slide, input, said });
        }
        for (const control of controls) {
            const button = document.createElement('button');
            button.type = 'button';
            button.append(control.label);
            if (control.key) {
                const key = document.createElement('kbd');
                key.textContent = control.key;
                button.append(key);
            }
            button.addEventListener('click', () => this.run(control));
            box.append(button);
            this.buttons.push({ control, button });
        }
        window.addEventListener('keydown', (event) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.code === 'KeyH') { this.toggle(); return; }
            // Keys go by their place, so that flying lies the same on every keyboard. Z and Y alone go by what is printed on
            // them: a German keyboard has them the other way round, and the start-up screen speaks of Z.
            const printed = event.key.toUpperCase();
            const place = /^Key[YZ]$/.test(event.code) && /^[YZ]$/.test(printed) ? `Key${printed}` : event.code;
            const hit = controls.find((c) => place === (/^\d$/.test(c.key) ? `Digit${c.key}` : `Key${c.key}`));
            if (hit) this.run(hit);
        });
        this.toggler.addEventListener('click', () => this.toggle());
        this.refresh();
    }

    /** Whether the numbers can be seen. */
    get visible(): boolean { return this.shown && this.open; }

    /** Shows the panel for the first time, once the start-up screen has gone. */
    show(): void {
        this.shown = true;
        this.place();
        this.refresh();
    }

    /** Shuts the panel down to its circle, or opens it out again. The button stays where it is, and keeps the focus. */
    toggle(): void {
        this.open = !this.open;
        this.place();
    }

    /** A few words above the numbers, for as long as the page is open. */
    note(text: string): void {
        const place = byId('card-note');
        place.textContent = text;
        place.hidden = text === '';
    }

    /** Frames a second, in their corner. */
    rate(text: string): void {
        if (this.rateText.value !== text) this.rateText.value = text;
    }

    private place(): void {
        if (!this.shown) return;
        this.root.hidden = false;
        this.root.classList.toggle('shut', !this.open);
        for (const part of this.inside) part.inert = !this.open;
        this.toggler.setAttribute('aria-expanded', String(this.open));
        this.toggler.title = this.open ? 'Hide the panel (H)' : 'Show the panel (H)';
        this.rateText.hidden = !this.rateShown;
    }

    /** Sets one line of the table, adding it the first time. `apart` draws a rule above it. */
    row(name: string, value: string, apart = false): void {
        let cell = this.cells.get(name);
        if (!cell) {
            const line = document.createElement('tr');
            if (apart) line.className = 'apart';
            const head = document.createElement('th');
            head.scope = 'row';
            head.textContent = name;
            cell = document.createElement('td');
            line.append(head, cell);
            this.rows.append(line);
            this.cells.set(name, cell);
        }
        if (cell.textContent !== value) cell.textContent = value;
    }

    /** Sliders show values that something else may change. */
    follow(): void {
        for (const { slide, input, said } of this.sliders) {
            const text = slide.said();
            if (said.value === text) continue;
            said.value = text;
            input.valueAsNumber = slide.value();
            input.setAttribute('aria-valuetext', text);
        }
    }

    refresh(): void {
        this.follow();
        for (const { control, button } of this.buttons) {
            if (control.state) button.setAttribute('aria-pressed', String(control.state()));
        }
    }

    private run(control: Control): void {
        control.act();
        this.refresh();
    }
}

/** Errors stay on the page. The same one is shown once, with a count. */
const seen = new Map<string, number>();
export function showTrouble(message: string): void {
    seen.set(message, (seen.get(message) ?? 0) + 1);
    const box = byId('trouble');
    box.textContent = [...seen].slice(0, 5).map(([text, n]) => (n > 1 ? `${text} (${n} times)` : text)).join('\n\n');
    box.hidden = false;
}
