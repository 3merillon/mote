/** WHY: select a tool or return to a landmark without leaving the world.
 * A captured mouse steers a virtual pointer. A free mouse can click a sector directly. */
import type { spade } from './world/spade.ts';
import type { Camera } from './camera.ts';
import { called, type ActionName } from './keys.ts';
import type { drapery } from './world/drapery.ts';
import { textiles } from './world/textiles.ts';
import './items.css';
import { atlasMenu } from './atlas-menu.ts';

type Cloth = Awaited<ReturnType<typeof drapery>>;
/** `key`: the action whose key is named beside the hint. */
interface Item { name: string; hint: string; key?: ActionName; icon: string; act: () => string | void }

export function itemWheel(camera: Camera, cloth: Cloth, place: (fabric: number) => string,
    visit: (destination: string) => void, shovel: ReturnType<typeof spade>,
    initialReticle = true, onReticle?: (on: boolean) => void) {
    window.addEventListener('keydown', e => {
        if (document.documentElement.classList.contains('clean') && (e.code === 'Tab' || e.code === 'F2')) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    }, true);
    const rawAtlas = atlasMenu(visit, () => {
        close();
        shovel.stop();
        cloth.release();
        camera.haltInput();
    });
    const atlas = () => { if (!document.documentElement.classList.contains('clean')) rawAtlas(); };
    const items: Item[] = [
        ...textiles.map(({name, mass}, i) => ({
            name, hint: 'Drop cloth · ' + Math.round(mass*1000) + ' g/m²',
            icon: '<i class="sample ' + name.toLowerCase() + '"></i>', act: () => place(i),
        })),
        { name: 'Remove', hint: 'Pack away cloth', icon: 'M6 9h20l-2 18H8ZM4 5h24M12 5V3h8v2M13 13v10m6-10v10', act: cloth.remove },
        { name: 'Shovel', hint: 'Equip or stow', key: 'shovel', icon: 'M21 3l8 8-3 3-8-8ZM22 10l-9 9M9 15l8 8-5 5-9 1 1-9Z', act: shovel.toggle },
        { name: 'Beach', hint: 'Walk on the sand', icon: 'M3 26q10-5 26 0M13 23l4-14M4 9q13-13 24 5ZM17 4l.4-2M12 10q1-4 5-6 4 4 4 8', act: () => visit('beach') },
        { name: 'Waterline', hint: 'Fly above the swell', icon: 'M3 11q4 3 8 0t9 0t9 0M3 17q4 3 8 0t9 0t9 0M3 23q4 3 8 0t9 0t9 0', act: () => visit('water') },
        { name: 'Rocks', hint: 'Fly over the bay', icon: 'M2 25l4-10 10-9 8 4 6 15ZM6 15l9 2 9-7M15 17l-3 8M16 6l-1 11', act: () => visit('rocks') },
        { name: 'Hills', hint: 'Walk inland', icon: 'M2 25 13 6l11 19ZM18 14l4-5 9 16h-7M8 15l4-1 2 2 3-3', act: () => visit('hills') },
        { name: 'Meadow', hint: 'Walk through the grass', key: 'meadow', icon: 'M4 27h24M14 27Q13 16 4 11q10 3 12 14Q13 10 20 4q-3 11-2 21 4-12 11-12-7 6-8 14', act: () => visit('meadow') },
        { name: 'Atlas', hint: 'Biomes, seeds and Earth · F2', icon: 'M16 3a13 13 0 1 0 0 26 13 13 0 1 0 0-26M3 16h26M16 3c-9 6-9 20 0 26 9-6 9-20 0-26', act: atlas },
    ];
    const hud = document.createElement('div');
    hud.id = 'items';
    hud.innerHTML = `
        <span id="aim"></span>
        <button id="inventory" type="button"><b class="act"><kbd>Tab</kbd> Tools &amp; places</b><b id="atlas-key" class="act"><kbd>F2</kbd> World atlas &amp; Earth</b><span id="item-hint"></span></button>
        <div id="wheel" role="dialog" aria-label="Items and places" hidden>
            <div id="sectors"></div>
            <div id="choice" aria-live="polite"><small></small><strong></strong><span></span></div>
            <footer>Scroll to choose &nbsp; · &nbsp; Click or Enter to use &nbsp; · &nbsp; Esc to close</footer>
        </div>`;
    document.querySelector('main')!.append(hud);
    const aimDot = hud.querySelector<HTMLElement>('#aim')!;
    const dialog = hud.querySelector<HTMLElement>('#wheel')!;
    const ring = hud.querySelector<HTMLElement>('#sectors')!;
    const toggle = hud.querySelector<HTMLButtonElement>('#inventory')!;
    const hint = toggle.querySelector<HTMLElement>('#item-hint')!;
    const choice = hud.querySelector<HTMLElement>('#choice')!;
    let reticleOn = initialReticle;
    aimDot.hidden = !reticleOn;
    const setReticle = (on?: boolean): boolean => {
        if (on !== undefined && on !== reticleOn) {
            reticleOn = on;
            aimDot.hidden = !reticleOn;
            onReticle?.(reticleOn);
        }
        return reticleOn;
    };
    // Leave a narrow gap between neighbouring sectors.
    const turn = 2*Math.PI/items.length;
    const edge = (r: number, sign: number) => (200+sign*r*Math.sin(turn/2-0.009))+' '+(200-r*Math.cos(turn/2-0.009));
    const buttons = items.map(({name,icon}, i) => {
        const b = document.createElement('button');
        const angle = i*turn;
        b.innerHTML = `<svg viewBox="0 0 400 400" aria-hidden="true">
            <path transform="rotate(${i*360/items.length} 200 200)" d="M${edge(197,-1)} A197 197 0 0 1 ${edge(197,1)} L${edge(99,1)} A99 99 0 0 0 ${edge(99,-1)} Z"/>
        </svg><span>${icon.startsWith('<') ? icon : '<svg aria-hidden="true" viewBox="0 0 32 32"><path d="'+icon+'"/></svg>'}${name}</span>`;
        b.style.setProperty('--x', (50+36.5*Math.sin(angle))+'%');
        b.style.setProperty('--y', (50-36.5*Math.cos(angle))+'%');
        b.onclick = () => { select(i); confirm(); };
        ring.append(b);
        return b;
    });
    let current = 0, x = 0, y = 0, until = 0;
    let scrolled = false;
    function select(i: number) {
        const next = (i + items.length)%items.length;
        if (next === current && choice.children[1].textContent) return;
        current = next;
        const item = items[current];
        buttons.forEach((b,k) => b.setAttribute('aria-pressed', String(k === current)));
        choice.children[0].textContent = current < 5 ? 'Equipment' : 'Travel';
        choice.children[1].textContent = item.name;
        const key = item.key && called(camera.keys.first(item.key));
        choice.children[2].textContent = item.hint + (key ? ' · ' + key : '');
    }
    function open() {
        if (!dialog.hidden || document.documentElement.classList.contains('clean')) return;
        shovel.stop();
        cloth.release();
        camera.haltInput();
        toggle.blur();
        dialog.hidden = false;
        scrolled = false;
        x = y = 0;
        select(current);
    }
    function close() { camera.held.clear(); dialog.hidden = true; }
    function confirm() {
        close();
        const message = items[current].act();
        if (message) {
            hint.textContent = message;
            until = performance.now()+2200;
        } else until = 0;
    }
    toggle.onclick = e => {
        if (e.detail > 0) toggle.blur();
        if ((e.target as HTMLElement).closest('#atlas-key')) atlas(); else open();
    };
    window.addEventListener('blur', close);
    window.addEventListener('keydown', e => {
        if (e.ctrlKey || e.metaKey || e.altKey || document.documentElement.dataset.ready !== 'true') return;
        if (dialog.hidden && (e.code !== 'Tab' || e.shiftKey || (e.target as HTMLElement)?.closest?.('#panel'))) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (dialog.hidden) { if (!e.repeat) open(); return; }
        if (e.code.startsWith('Arrow')) scrolled = true;
        if (e.code === 'ArrowRight' || e.code === 'ArrowDown') select(current+1);
        if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') select(current-1);
        if (e.repeat) return;
        if (e.code === 'Escape' || e.code === 'Tab' || camera.keys.of(e.code) === 'items') close();
        if (e.code === 'Enter' || e.code === 'Space') confirm();
    }, true);
    window.addEventListener('wheel', e => {
        if (dialog.hidden) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        scrolled = true;
        select(current+Math.sign(e.deltaY));
    }, {capture:true, passive:false});
    window.addEventListener('pointermove', e => {
        if (dialog.hidden) return;
        e.stopImmediatePropagation();
        // Pointer lock can report relative motion even while a wheel click
        // is being made. Keep an explicit scroll or key choice until use.
        if (scrolled && document.pointerLockElement) return;
        scrolled = false;
        if (document.pointerLockElement) {
            x += e.movementX; y += e.movementY;
            const scale = Math.max(1,Math.hypot(x,y)/80);
            x /= scale; y /= scale;
        } else {
            x = e.clientX-innerWidth/2; y = e.clientY-innerHeight/2;
        }
        if (Math.hypot(x,y)>12) select(Math.round(Math.atan2(x,-y)/turn));
    }, true);
    window.addEventListener('pointerdown', e => {
        if (!dialog.hidden) e.stopImmediatePropagation();
    }, true);
    window.addEventListener('click', e => {
        if (dialog.hidden || (!scrolled && (e.target as HTMLElement).closest?.('#sectors button'))) return;
        e.stopImmediatePropagation();
        confirm();
    }, true);
    const update = () => {
        if (cloth.focused || !dialog.hidden) return;
        const near = cloth.present && cloth.sheet.nearby(camera.eye);
        const label = shovel.hint() || (near ? 'Right drag to lift' : document.pointerLockElement ? '' : 'Click to look');
        if (until && performance.now() < until) return;
        until = 0;
        if (hint.textContent !== label) hint.textContent = label;
    };
    return { open, atlas, reticle: setReticle, hasReticle: () => reticleOn, update };
}
