/** Scratch terrain tour. Navigation never rebuilds or reconfigures the world. */
import type { Keys } from './keys.ts';

export type View = 'foot' | 'ridge' | 'air' | 'original';
export function geology(names: readonly string[], keys: Keys, go: (name: string, view?: View) => void, checks: readonly string[], toggleRelief: () => boolean) {
    const bar = document.createElement('nav');
    bar.id = 'geology';
    bar.setAttribute('aria-label','Geology tour');
    bar.innerHTML = `<button aria-label="Previous formation" title="Previous  [" data-prev>←</button>
        <select aria-label="Rock region"></select><button aria-label="Next formation" title="Next  ]" data-next>→</button>
        <span></span><select aria-label="View distance"><option value="">Featured</option><option value="air">Air · 225 m</option><option value="ridge">Ridge · 26 m</option><option value="foot">Ground</option></select>
        <button type="button" data-rock aria-label="Mineral relief" aria-pressed="true" title="Compare mineral relief at the current camera">Relief on</button>
        <button title="Hide or show tour  (backslash)" aria-label="Hide tour" data-hide>×</button>`;
    const style = document.createElement('style');
    style.textContent = `
    #geology {position:fixed;left:50%;transform:translateX(-50%);bottom:18px;padding:5px;display:flex;gap:2px;align-items:center;
      color:#f5f3ed;background:rgba(21,23,24,.93);border:1px solid #ffffff32;border-radius:12px;box-shadow:0 3px 16px #0003;z-index:2}
    html:not([data-ready=true]) #geology,#geology[hidden]{display:none}
    #geology button,#geology select{cursor:pointer;background:transparent;border:none;font:500 14px/1.3 system-ui;color:inherit;height:34px;padding:0 7px;border-radius:7px}
    #geology select:first-of-type{font-weight:650;color:#ffd0a9}
    #geology option{background:#202222;color:white}
    #geology button{font-size:19px;width:35px;padding:0}
    #geology [data-rock]{width:78px;font-size:13px;white-space:nowrap}
    #geology [data-rock][aria-pressed=true]{background:#ffe6c21a;color:#ffd0a9}
    #geology button:hover,#geology select:hover{background:#ffffff1c}
    #geology span{height:19px;border-left:1px solid #ffffff35;margin:0 5px}
    @media(max-width:470px){#geology select{max-width:29vw;font-size:12px;padding:0 2px}#geology button{width:27px}}
    `;
    document.head.append(style);
    document.body.append(bar);
    const button = bar.querySelector<HTMLButtonElement>('[data-rock]')!;
    button.onclick = () => {
        const enabled = toggleRelief();
        button.textContent = enabled ? 'Relief on' : 'Relief off';
        button.setAttribute('aria-pressed',String(enabled));
        button.blur();
    };
    const region = bar.querySelectorAll('select')[0]!, distance = bar.querySelectorAll('select')[1]!;
    const title = (key: string): string => key === 'redbeds' ? 'Red beds' : key === 'organpipe' ? 'Organ pipes' : key.charAt(0).toUpperCase()+key.slice(1);
    region.add(new Option('Geology tour',''));
    region.options[0]!.disabled = true;
    names.forEach((n,i) => region.add(new Option(String(i+1).padStart(2,'0')+'   '+title(n),n)));
    const checkGroup = document.createElement('optgroup');
    checkGroup.label = 'Inspection points';
    checks.forEach((name,i) => checkGroup.append(new Option(['Pillar close-up','Rock boundary','Folded beds'][i],name)));
    region.append(checkGroup);
    const prior = new Option('Original view','original');
    distance.add(prior);
    function travel(n: string): void {
        go(n, distance.value && (n === 'ironstone' || distance.value !== 'original') ? distance.value as View : undefined);
        if (document.activeElement instanceof HTMLElement && bar.contains(document.activeElement)) document.activeElement.blur();
    }
    function step(n: number): void {
        const i = names.indexOf(region.value);
        travel(names[((i < 0 && n < 0 ? 0 : i)+names.length+n)%names.length]!);
    }
    region.onchange = distance.onchange = () => travel(region.value || names[0]!);
    bar.querySelector<HTMLButtonElement>('[data-prev]')!.onclick = () => step(-1);
    bar.querySelector<HTMLButtonElement>('[data-next]')!.onclick = () => step(1);
    bar.querySelector<HTMLButtonElement>('[data-hide]')!.onclick = () => { bar.hidden = true; };
    window.addEventListener('keydown', (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.repeat || keys.of(e.code) || document.documentElement.dataset.ready !== 'true') return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        if (e.code === 'Backslash') bar.hidden = !bar.hidden;
        else if (e.code === 'BracketLeft') step(-1);
        else if (e.code === 'BracketRight') step(1);
        else return;
        e.preventDefault();
    });
    return (index: number, view?: string): void => {
        region.value = names[index] ?? checks[index - names.length] ?? '';
        distance.disabled = index >= names.length;
        prior.hidden = prior.disabled = region.value !== 'ironstone';
        distance.value = view ?? '';
    };
}
