/**
 * WHY: how the spade is held. It points where the cursor is, and what it would take there is shown in the picture (src/gpu/bite.ts). The mouse buttons and two keys use it, and the wheel changes its size. No click takes
 * the mouse: the first one digs. To look round, the middle button is held, or a key: then the mouse turns the gaze, and afterwards the cursor is where it was. Whoever has given the mouse away before, by a click
 * without a spade, points with the middle of the picture. On the page lies a dot there, and round it, or round the cursor, where the spade points into the sky and there is nothing to take, a ring that says how large it is.
 */
import { belongsTo, type Camera } from './camera.ts';
import { MIDDLE, type Spot } from './gpu/look.ts';
import type { Doing, Spade } from './world/spade.ts';

const byButton: Readonly<Record<number, Doing>> = { 0: 'dig', 2: 'build' };
const STILL = 4;                // pixels: a middle button that moved no further than this breaks a piece out

export class SpadeRing {
    private readonly ring = document.createElement('div');
    private readonly spade: Spade;
    private readonly canvas: HTMLCanvasElement;
    private readonly camera: Camera;
    private wide = -1;
    private seen = '';
    /** The key or button that is held, so that letting go of another does not end it. */
    private held: string | number | null = null;
    /** Where the cursor was last over the picture. */
    private cursor: Spot = MIDDLE;
    private shown: Spot | null = null;

    /** `busy`: does the left button move something else now, as the sun? */
    constructor(canvas: HTMLCanvasElement, camera: Camera, spade: Spade, busy: () => boolean) {
        this.canvas = canvas;
        this.camera = camera;
        this.spade = spade;
        this.ring.id = 'ring';
        this.ring.hidden = true;
        this.ring.setAttribute('aria-hidden', 'true');
        canvas.after(this.ring);
        const begin = (by: string | number, doing: Doing): void => { if (this.held !== null) return; this.held = by; spade.press(doing, this.on()); };
        const end = (by?: string | number): void => { if (by !== undefined && by !== this.held) return; this.held = null; spade.release(); };
        const follow = (event: PointerEvent): void => { if (!this.locked) this.cursor = [event.offsetX / Math.max(1, canvas.clientWidth), event.offsetY / Math.max(1, canvas.clientHeight)]; };
        // Where the middle button was pressed, until the mouse has gone further than STILL; whether it turns the gaze since; and when the right one was let go.
        let middle: readonly [number, number] | null = null, turns = false, heaped = -Infinity;
        const rests = (): void => { middle = null; if (turns) camera.hold(false); turns = false; };
        camera.tool = () => spade.inHand;
        canvas.addEventListener('pointerdown', (event) => {
            follow(event);
            if (!spade.inHand) return;
            if (event.button === 1) { event.preventDefault(); middle = [event.clientX, event.clientY]; }
            const doing = byButton[event.button];
            if (doing && !(event.button === 0 && busy())) begin(event.button, doing);
        });
        // Else the browser begins to scroll a page that has nothing to scroll.
        canvas.addEventListener('mousedown', (event) => { if (event.button === 1) event.preventDefault(); });
        canvas.addEventListener('pointermove', (event) => {
            follow(event);
            // With the mouse given away the cursor stands still, and only its steps are told.
            if (middle && this.locked) middle = [middle[0] - event.movementX, middle[1] - event.movementY];
            if (middle && Math.hypot(event.clientX - middle[0], event.clientY - middle[1]) > STILL) { middle = null; turns = true; camera.hold(true); }
        });
        // A second button held beside the first comes as a move, not as another press.
        window.addEventListener('pointerup', () => {
            if (this.held === 2) heaped = performance.now();
            if (typeof this.held === 'number') end();
            if (middle && spade.inHand) spade.loosen();
            rests();
        });
        window.addEventListener('pointercancel', () => { if (typeof this.held === 'number') end(); rests(); });
        document.addEventListener('pointerlockchange', () => { if (typeof this.held === 'number') end(); });
        // Also where the button is let go over the panel.
        window.addEventListener('contextmenu', (event) => { if ((spade.inHand && event.target === canvas) || this.held === 2 || performance.now() - heaped < 100) event.preventDefault(); });
        window.addEventListener('keydown', (event) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || belongsTo(event)) return;
            const name = camera.keys.of(event.code);
            if (name === 'look') { event.preventDefault(); camera.hold(true); }
            if (name !== 'dig' && name !== 'build') return;
            event.preventDefault();
            spade.inHand = true;
            begin(event.code, name);
        });
        window.addEventListener('keyup', (event) => { end(event.code); if (camera.keys.of(event.code) === 'look') camera.hold(false); });
        window.addEventListener('blur', () => { end(); camera.hold(false); });
        camera.wheel = (notches) => { if (spade.inHand) spade.resize(Math.exp(-0.12 * notches)); return spade.inHand; };
    }

    private get locked(): boolean { return document.pointerLockElement === this.canvas; }
    /** Where in the picture it points. */
    on(): Spot { return this.locked && !this.camera.lent ? MIDDLE : this.cursor; }

    /** Once a frame. */
    draw(shown: boolean): void {
        const { ring, spade, canvas, camera } = this, on = shown && spade.inHand;
        if (ring.hidden === on) { ring.hidden = !on; canvas.classList.toggle('digs', on); }
        if (!on) return;
        const at = this.on();
        if (at !== this.shown) {
            this.shown = at;
            ring.classList.toggle('free', at !== MIDDLE);
            ring.style.setProperty('--x', `${(100 * at[0]).toFixed(3)}%`);
            ring.style.setProperty('--y', `${(100 * at[1]).toFixed(3)}%`);
        }
        const away = spade.aim?.away ?? 0, part = away > 0 ? spade.size / away : spade.share;
        const wide = Math.round(2 * Math.min(2, part) * 0.5 * canvas.clientHeight / Math.tan(0.5 * camera.view().fov));
        if (wide !== this.wide) { this.wide = wide; ring.style.setProperty('--wide', `${wide}px`); }
        const seen = spade.aim ? spade.pressed ?? 'ready' : 'sky';
        if (seen !== this.seen) { this.seen = seen; ring.dataset.state = seen; }
    }
}
