/** WHY: moving between biomes keeps the world. Choosing another seed
 * deliberately reloads it and leaves temporary edits behind. */
import { classic, mapped, nextWorld, planet, sites, visitEarth } from './world/atlas.ts';
import './atlas.css';

const palette = ['#e0b97a', '#58d0c6', '#97a4be', '#72b8e7', '#8dc181', '#e9bc55', '#e17d4d', '#cce4ed', ...(mapped ? ['#e6eef5', '#4fa85c', '#aab6c4', '#dfe7ee', '#6fa58b', '#c8bd74'] : []), '#42aecb', '#b6b860', '#9ec7a0'];

export function atlasMenu(visit: (id: string) => void, pause: () => void) {
    const map = document.createElement('dialog');
    map.id = 'atlas';
    map.setAttribute('aria-labelledby', 'atlas-name');
    map.innerHTML = `
        <header><div><small>WORLD ATLAS</small><h2 id="atlas-name"></h2></div>
        <button id="atlas-close" aria-label="Close atlas">×</button></header>
        <section aria-label="Destinations"></section>
        <form><label for="planet-seed">World seed</label>
            <div><input id="planet-seed" autocomplete="off" placeholder="Enter a seed" required>
            <button type="button" id="roll">Randomise</button><button type="submit">Generate</button>
            <button type="button" id="earth">The real Earth</button></div>
            <p>Generating a world reloads the page and clears temporary edits.</p>
        </form>`;
    document.body.append(map);
    map.querySelector('h2')!.textContent = planet;
    const places = [{ id: 'beach', title: mapped ? 'Olowalu' : 'Home bay', description: mapped ? 'Maui, Hawaii: where the walk begins' : 'Coastal meadow and sand' }, ...(classic ? [] : sites)];
    for (const [i, place] of places.entries()) {
        const b = document.createElement('button');
        b.dataset.biome = place.id;
        b.style.setProperty('--land', palette[i]!);
        b.innerHTML = `<strong>${place.title}</strong><span>${place.description}</span>`;
        b.onclick = () => {
            map.close();
            visit(place.id);
        };
        map.querySelector('section')!.append(b);
    }
    const input = map.querySelector('input')!;
    input.value = classic || mapped ? 'Peregrine' : planet;
    map.querySelector<HTMLButtonElement>('#earth')!.onclick = visitEarth;
    map.querySelector<HTMLButtonElement>('#earth')!.hidden = mapped;
    map.querySelector<HTMLButtonElement>('#roll')!.onclick = () => {
        input.value = crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36);
    };
    map.querySelector('form')!.onsubmit = (e) => {
        e.preventDefault();
        if (input.value.trim()) nextWorld(input.value);
    };
    map.querySelector<HTMLButtonElement>('#atlas-close')!.onclick = () => map.close();
    function show() {
        pause();
        if (document.pointerLockElement) document.exitPointerLock();
        map.showModal();
    }
    window.addEventListener(
        'keydown',
        (e) => {
            if (document.documentElement.dataset.ready !== 'true') return;
            if (map.open) {
                e.stopImmediatePropagation();
                if (e.code === 'F2' && !e.repeat) map.close();
            } else if (e.code === 'F2' && !e.repeat) {
                e.preventDefault();
                e.stopImmediatePropagation();
                show();
            }
        },
        true,
    );
    return show;
}
