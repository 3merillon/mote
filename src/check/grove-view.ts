/** WHY: a plan view exposes a lost tree or wrong crown area without a camera or lighting change. */
import { CLEARING, FELL, SIDE, crown, crowns, grow, revisit, seedPlot } from './grove.ts';

type Trees = ReturnType<typeof crowns>;
const slider = document.querySelector<HTMLInputElement>('#year')!;
const wind = document.querySelector<HTMLInputElement>('#wind')!;
const control = document.querySelector<HTMLSelectElement>('#control')!;
const show = (id: string, value: string) => { document.getElementById(id)!.textContent = value; };
const history = [seedPlot()];
for (let year = 1; year <= 24; year++) history.push(grow(history.at(-1)!, year, true));

function draw(id: string, trees: Trees): void {
    const c = document.querySelector<HTMLCanvasElement>(id)!.getContext('2d')!;
    c.fillStyle = '#24332b';
    c.fillRect(0, 0, 768, 768);
    for (const tree of trees) {
        const phase = Math.min(Math.PI, Math.max(0, wind.valueAsNumber - tree.arrival));
        const r = tree.radius * 6, x = tree.x * 6 + r * 0.4 * Math.sin(phase), z = tree.z * 6;
        c.beginPath();
        c.arc(x + 0.3 * r, z + 0.45 * r, r, 0, Math.PI * 2);
        c.fillStyle = '#101b17';
        c.fill();
        const tint = c.createRadialGradient(x - r / 3, z - r / 3, 0, x, z, r);
        tint.addColorStop(0, r < 8 ? '#daeb9b' : '#91be84');
        tint.addColorStop(1, r < 8 ? '#719055' : '#38684e');
        c.fillStyle = tint;
        c.beginPath();
        c.arc(x, z, r, 0, Math.PI * 2);
        c.fill();
    }
    c.beginPath();
    c.arc(24 * (CLEARING % SIDE + 0.5), 24 * (Math.floor(CLEARING / SIDE) + 0.5), 16, 0, Math.PI * 2);
    c.strokeStyle = '#ffca62';
    c.lineWidth = 3;
    c.stroke();
}

function update(): void {
    const year = slider.valueAsNumber;
    const live = crowns(history[year]!, year);
    let other = crowns(revisit(year, control.value !== 'forget'), year);
    if (control.value === 'scatter') {
        // A fixed permutation of the sites. Same population and radius distribution.
        other = live.map((t) => {
            const i = (t.i * 613 + 79) % (SIDE * SIDE);
            return crown(i, t.born, year);
        });
    }
    draw('#kept', live);
    draw('#other', other);
    const tree = live.find((t) => t.i === CLEARING);
    show('date', 'Year ' + year);
    show('time', wind.valueAsNumber.toFixed(2) + ' s');
    show('status', year < FELL ? 'Original tree' : tree ? 'Replacement born in year ' + tree.born : 'Tree removed · site open');
    show('comparison', control.selectedOptions[0]!.textContent + ' · ' + other.length + ' trees');
    const area = live.reduce((a, t) => a + Math.PI * t.radius ** 2, 0);
    show('stats', live.length + ' trees · ' + (100 * area / 128 ** 2).toFixed(1) + '% crown cover · overhead sun');
}

slider.oninput = wind.oninput = control.onchange = update;
update();
