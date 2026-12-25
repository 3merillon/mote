/**
 * WHY: the panel on the page: a few sections that open and shut on their own and stay as they were left. What stands in them is said in
 * plain lists (`Section`), so a switch or a slider more is one more line in src/sections.ts, and nothing here.
 * Whatever has a key does the same with a click, so nothing depends on knowing the keys, and beside it stands the key it has now.
 *
 * The title bar is one button: a click (or its key) shuts the panel down to a circle that holds only the mark, and the circle opens it out
 * again. The mark never moves, so it is always where the hand left it. Nothing is measured for numbers that cannot be seen: neither while
 * the panel is shut nor while their section is. The frame rate is apart, plain text in a corner, with its own switch.
 */
import { belongsTo } from './camera.ts';
import { called, type ActionName, type Keys } from './keys.ts';
import { group, type Kept } from './store.ts';

export const byId = <T extends HTMLElement>(id: string): T => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`the page has no #${id}`);
    return element as T;
};

/** `hint`: a sentence for whoever rests on it with the mouse, and for screen readers. `when`: only then is it there. `capText`: a fixed key shown beside it when its key is not in the table. */
interface Named { readonly label: string; readonly hint?: string; readonly when?: () => boolean; readonly capText?: string }
/** Turns something on and off. */
export interface Switch extends Named { readonly kind: 'switch'; readonly key?: ActionName; readonly state: () => boolean; readonly act: () => void }
/** Does something once. */
export interface Press extends Named { readonly kind: 'button'; readonly key?: ActionName; readonly act: () => void }
/** A value to drag. `said`: the value in words, with its unit. */
export interface Slider extends Named {
    readonly kind: 'slider'; readonly least: number; readonly most: number; readonly step: number;
    readonly value: () => number; readonly said: () => string; readonly set: (value: number) => void;
}
/** One of several: side by side if they are few, else in a list. `value` may be none of them. `keys`: what its keys do. */
export interface Choice extends Named {
    readonly kind: 'choice'; readonly options: readonly (readonly [value: string, label: string])[];
    readonly value: () => string; readonly said?: () => string; readonly set: (value: string) => void;
    readonly keys?: Partial<Record<ActionName, () => void>>;
}
/** Something to read. */
export interface Readout extends Named { readonly kind: 'readout'; readonly said: () => string }
export type Item = Switch | Press | Slider | Choice | Readout;

export interface Section {
    /** Under this name it is remembered whether it is open. */
    readonly id: string;
    readonly title: string;
    /** Open on the first visit. */
    readonly open?: boolean;
    /** A few words on top; keys stand in [brackets]. */
    readonly note?: () => string;
    readonly items: readonly Item[];
}

const FEW = 5;      // options side by side, at most
/** Keys that work behind the start-up screen already: what is hinted at there. The rest waits until it is gone, for nobody would see what they did. */
const EARLY: readonly ActionName[] = ['orbit', 'bands', 'bounce', 'keys'];
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, about: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const element = Object.assign(document.createElement(tag), about);
    element.append(...inside);
    return element;
};
const write = (at: HTMLElement, text: string): void => { if (at.textContent !== text) at.textContent = text; };
/** After a click with the mouse the keys go back to flying: a button that kept the focus would take the space bar. Whoever came by keyboard stays where they are. */
export const letGo = (event: MouseEvent): void => { if (event.detail > 0 && event.currentTarget instanceof HTMLElement) event.currentTarget.blur(); };

export class Panel {
    private readonly root = byId('panel');
    private readonly toggler = byId<HTMLButtonElement>('toggle');
    /** What the circle covers when shut: out of reach of the keyboard and of screen readers then. */
    private readonly inside = [byId('panel-body'), byId('links')];
    private readonly rateText = byId<HTMLOutputElement>('rate');
    private readonly rows = make('tbody', { id: 'rows' });
    private readonly cells = new Map<string, HTMLTableCellElement>();
    private readonly drawn: { readonly box: HTMLDetailsElement; readonly follow: (() => void)[] }[] = [];
    private readonly caps: { readonly name: ActionName; readonly cap: HTMLElement }[] = [];
    private readonly does = new Map<ActionName, () => void>();
    private readonly numbers: HTMLDetailsElement;
    private readonly keys: Keys;
    private readonly kept: Kept;
    private open: boolean;
    /** Whether the start-up screen has gone and the panel been shown once. */
    private shown = false;
    private rateShown: boolean;

    /** `usually`: whether it is open on the first visit. */
    constructor(keys: Keys, kept: Kept, sections: readonly Section[], usually = true) {
        this.keys = keys;
        this.kept = kept;
        const page = group(kept.get('page'));
        this.open = typeof page['shut'] === 'boolean' ? !page['shut'] : usually;
        this.rateShown = page['rate'] !== false;
        const box = byId('controls');
        for (const section of sections) box.append(this.section(section));
        this.numbers = this.section({
            id: 'numbers', title: 'Numbers', items: [{
                kind: 'switch', label: 'Frame rate in the corner', key: 'rate', state: () => this.rateShown,
                act: () => { this.rateShown = !this.rateShown; this.place(); this.keep(); },
            }],
        });
        this.numbers.append(make('table', {}, make('caption', { className: 'visually-hidden' }, 'Readouts'), this.rows));
        box.append(this.numbers);
        this.does.set('panel', () => this.toggle());
        window.addEventListener('keydown', (event) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || belongsTo(event)) return;
            const name = keys.of(event.code), act = name && this.does.get(name);
            if (!act || !(this.shown || EARLY.includes(name))) return;
            event.preventDefault();
            this.run(act);
        });
        this.toggler.addEventListener('click', () => this.toggle());
        this.name();
        this.refresh();
    }

    /** Whether any of it can be seen. */
    get visible(): boolean { return this.shown && this.open; }
    /** Whether the numbers can be: only then is each pass timed. */
    get measuring(): boolean { return this.visible && this.numbers.open; }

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
        this.keep();
    }

    /** A few words above the sections, for as long as the page is open. `seen`: they must be, so a panel that was left shut is open this once. */
    note(text: string, seen = false): void {
        const place = byId('card-note');
        place.textContent = text;
        place.hidden = text === '';
        if (seen) this.open = true;
    }

    /** Frames a second, in their corner. */
    rate(text: string): void { write(this.rateText, text); }

    /** Sets one line of the numbers, adding it the first time. `apart` draws a rule above it. */
    row(name: string, value: string, apart = false): void {
        let cell = this.cells.get(name);
        if (!cell) {
            cell = make('td');
            this.rows.append(make('tr', { className: apart ? 'apart' : '' }, make('th', { scope: 'row' }, name), cell));
            this.cells.set(name, cell);
        }
        write(cell, value);
    }

    /** Everything in the open sections shows what is so now: something else may have changed it. */
    refresh(): void {
        for (const { box, follow } of this.drawn) if (box.open) for (const each of follow) each();
    }

    /** The keys have changed: the names on the page follow. */
    name(): void {
        for (const { name, cap } of this.caps) {
            const key = called(this.keys.first(name));
            write(cap, key);
            cap.hidden = key === '';
        }
        this.place();
    }

    private run(act: () => void): void {
        act();
        this.refresh();
    }

    private place(): void {
        const key = called(this.keys.first('panel'));
        this.toggler.title = `${this.open ? 'Hide' : 'Show'} the panel${key && ` (${key})`}`;
        if (!this.shown) return;
        this.root.hidden = false;
        this.root.classList.toggle('shut', !this.open);
        for (const part of this.inside) part.inert = !this.open;
        this.toggler.setAttribute('aria-expanded', String(this.open));
        this.rateText.hidden = !this.rateShown;
        this.refresh();
    }

    private keep(): void { this.kept.set('page', { ...group(this.kept.get('page')), shut: !this.open, rate: this.rateShown }); }

    private section({ id, title, open = false, note, items }: Section): HTMLDetailsElement {
        const was = group(this.kept.get('open'))[id];
        const box = make('details', { id, className: 'section', open: typeof was === 'boolean' ? was : open }, make('summary', {}, title));
        const follow: (() => void)[] = [];
        this.drawn.push({ box, follow });
        if (note) {
            const words = make('p', { className: 'words' });
            let was = '';
            follow.push(() => {
                const text = note();
                if (text !== was) words.replaceChildren(...text.split(/\[([^\]]+|\])\]/).map((part, k) => (k % 2 ? make('kbd', {}, part) : part)));
                was = text;
                words.hidden = text === '';
            });
            box.append(words);
        }
        items.forEach((item, at) => {
            const made = this.item(item, `${id}-${at}`, follow), { when } = item;
            if (when) follow.push(() => { made.hidden = !when(); });
            // Buttons that follow each other stand two in a line.
            const last = box.lastElementChild!;
            if (item.kind !== 'button') box.append(made); else if (last.className === 'buttons') last.append(made); else box.append(make('div', { className: 'buttons' }, made));
        });
        box.querySelector('summary')!.addEventListener('click', letGo);
        box.addEventListener('toggle', () => {
            this.refresh();
            // A section that is as it comes is not written down: it follows what comes, should that change.
            if ((group(this.kept.get('open'))[id] ?? open) !== box.open) this.kept.set('open', { ...group(this.kept.get('open')), [id]: box.open });
        });
        return box;
    }

    /** The key an action has, beside what does it. */
    private cap(name: ActionName): HTMLElement {
        const cap = make('kbd');
        this.caps.push({ name, cap });
        return cap;
    }

    private item(item: Item, id: string, follow: (() => void)[]): HTMLElement {
        const { label, hint = '' } = item;
        if (item.kind === 'switch' || item.kind === 'button') {
            const button = make('button', { type: 'button', title: hint, className: item.kind }, make('span', {}, label));
            if (item.key) { button.append(this.cap(item.key)); this.does.set(item.key, item.act); }
            else if (item.capText) button.append(make('kbd', {}, item.capText));
            button.addEventListener('click', (event) => { letGo(event); this.run(item.act); });
            if (item.kind === 'switch') {
                button.role = 'switch';
                follow.push(() => { button.ariaChecked = String(item.state()); });
            }
            return button;
        }
        const said = make('output');
        if (item.kind === 'readout') {
            follow.push(() => write(said, item.said()));
            return make('div', { className: 'readout', title: hint }, make('span', {}, label), said);
        }
        if (item.kind === 'slider') {
            const input = make('input', { type: 'range', min: String(item.least), max: String(item.most), step: String(item.step) });
            input.addEventListener('input', () => this.run(() => item.set(input.valueAsNumber)));
            follow.push(() => {
                const text = item.said();
                write(said, text);
                input.valueAsNumber = item.value();
                input.ariaValueText = text;
            });
            return make('label', { className: 'slider', title: hint }, make('span', {}, label), said, input);
        }
        const caps = (Object.entries(item.keys ?? {}) as [ActionName, () => void][]).map(([name, act]) => { this.does.set(name, act); return this.cap(name); });
        if (item.said) follow.push(() => write(said, item.said!()));
        if (item.options.length > FEW) {
            const list = make('select', {}, ...item.options.map(([value, words]) => make('option', { value }, words)));
            list.addEventListener('change', () => { this.run(() => item.set(list.value)); list.blur(); });
            follow.push(() => { if (list.value !== item.value() && document.activeElement !== list) list.value = item.value(); });
            return make('label', { className: 'list', title: hint }, make('span', {}, label), ...caps, said, list);
        }
        const dots = item.options.map(([value, words]) => {
            const input = make('input', { type: 'radio', name: id, value });
            input.addEventListener('change', () => this.run(() => item.set(value)));
            // Or the arrow keys would go on choosing here instead of flying. Clicks that come from those keys leave it where it is (`detail` is 0).
            input.addEventListener('click', letGo);
            return { input, all: make('label', {}, input, make('span', {}, words)) };
        });
        follow.push(() => { const now = item.value(); for (const { input } of dots) input.checked = input.value === now; });
        return make('fieldset', { className: 'choice', title: hint }, make('legend', {}, make('span', {}, label), ...caps, said), make('div', {}, ...dots.map((d) => d.all)));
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
