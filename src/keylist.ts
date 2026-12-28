/**
 * WHY: the list of all keys, over the picture, and the place to change them: click a key, press the one it shall be. A key that did
 * something else changes places with it, and the list says so, for nothing on the page may be left without its key unnoticed.
 */
import { ACTIONS, GROUPS, NAMES, called, hearLayout, mayBeKey, type ActionName, type Keys } from './keys.ts';
import { askConfirm, byId, letGo } from './panel.ts';

interface Row { readonly name: ActionName; readonly caps: readonly HTMLButtonElement[]; readonly usual: HTMLButtonElement }

export class KeyList {
    private readonly box = byId<HTMLDialogElement>('keys');
    private readonly said = byId('keys-said');
    private readonly rows: Row[] = [];
    private readonly all = byId<HTMLButtonElement>('keys-usual');
    private readonly keys: Keys;
    private readonly renamed: () => void;
    /** The place that waits for a key. */
    private waiting: { readonly name: ActionName; readonly place: 0 | 1 } | null = null;

    /** `renamed`: told when the browser has said what the keys are called. */
    constructor(keys: Keys, renamed: () => void) {
        this.keys = keys;
        this.renamed = renamed;
        const list = byId('keys-list');
        for (const title of GROUPS) {
            const part = document.createElement('section'), head = document.createElement('h3');
            head.textContent = title;
            part.append(head);
            for (const name of NAMES) if (ACTIONS[name].group === title) part.append(this.row(name));
            list.append(part);
        }
        this.all.addEventListener('click', () => {
            this.stop();
            askConfirm({
                title: 'Reset all key bindings?',
                lead: 'This clears all custom key assignments and restores:',
                clears: ['Every action in the table of keys returned to its usual key'],
                keeps: 'Your mouse sensitivity, graphics quality, lighting and camera stay untouched.',
                action: 'Reset all keys',
            }, () => { keys.reset(); this.tell('All keys are the usual ones again.'); });
        });
        byId('keys-shut').addEventListener('click', () => this.box.close());
        // Before anybody else: a key that is being chosen must not do what it did so far, and Escape only ends the choosing.
        window.addEventListener('keydown', (event) => {
            if (!this.box.open || document.getElementById('confirm')?.hasAttribute('open')) return;
            if (this.waiting) {
                // Ctrl + R is still the browser's; Ctrl alone is told that it cannot be given.
                if ((event.ctrlKey || event.metaKey || event.altKey) && mayBeKey(event.code)) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (event.repeat) return;
                if (event.code === 'Escape') { this.stop(); this.tell('Left as it was.'); } else this.take(event.code, event.key);
            } else if (keys.of(event.code) === 'keys' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                event.stopImmediatePropagation();
                this.box.close();
            }
        }, { capture: true });
        this.box.addEventListener('close', () => this.stop());
        this.name();
    }

    open(): void {
        if (this.box.open) return;
        document.exitPointerLock();
        this.tell('');
        this.box.showModal();
        // The person may have changed to another layout since.
        void hearLayout().then(this.renamed);
    }

    /** The keys have changed. */
    name(): void {
        for (const { name, caps, usual } of this.rows) {
            caps.forEach((cap, place) => {
                const waits = this.waiting?.name === name && this.waiting.place === place, key = called(this.keys.keys(name)[place]!);
                cap.textContent = waits ? '...' : key;
                cap.classList.toggle('waits', waits);
                cap.ariaLabel = `${ACTIONS[name].label}, ${place ? 'second' : 'first'} key: ${key || 'none'}`;
            });
            usual.disabled = this.keys.isUsual(name);
        }
        this.all.disabled = !this.keys.changed;
    }

    private row(name: ActionName): HTMLElement {
        const row = document.createElement('div'), label = document.createElement('span');
        row.className = 'key';
        label.textContent = ACTIONS[name].label;
        const button = (act: () => void): HTMLButtonElement => {
            const made = document.createElement('button');
            made.type = 'button';
            made.addEventListener('click', (event) => { letGo(event); act(); });
            return made;
        };
        const caps = ([0, 1] as const).map((place) => button(() => {
            this.waiting = { name, place };
            this.name();
            this.tell(`Press the key for "${ACTIONS[name].label}". Esc leaves it as it is.`);
        }));
        const usual = button(() => { this.stop(); this.keys.reset(name); this.tell(`"${ACTIONS[name].label}" has its usual key again.`); });
        usual.className = 'icon';
        usual.ariaLabel = usual.title = `The usual key for "${ACTIONS[name].label}"`;
        usual.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M3 3v3.5h3.5M3.3 6.4A5.2 5.2 0 1 1 3 9.6"/></svg>';
        row.append(label, ...caps, usual);
        this.rows.push({ name, caps, usual });
        return row;
    }

    private take(code: string, letter: string): void {
        const { name, place } = this.waiting!;
        if (!mayBeKey(code)) { this.tell(`${letter === ' ' || !letter ? 'That key' : letter} is needed by the browser. Press another, or Esc.`); return; }
        this.waiting = null;
        const { from, swapped } = this.keys.give(name, place, code), mine = `"${ACTIONS[name].label}" has ${called(code)}`;
        this.tell(!from ? `${mine}.` : `${mine} now, which was "${ACTIONS[from].label}". ${swapped ? `That has ${called(swapped)} instead.` : this.keys.keys(from).some(Boolean) ? 'That keeps its other key.' : 'That has no key any more.'}`);
        this.name();
    }

    private stop(): void {
        if (!this.waiting) return;
        this.waiting = null;
        this.name();
    }
    private tell(text: string): void { this.said.textContent = text; }
}
