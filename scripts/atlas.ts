/** WHY: exercise travel and reseeding in the visitor's world. Measure the
 * stored ground under the same three viewpoints, independently of its colour. */
import { openPage, ready, type Page } from './chrome.ts';

async function survey(page: Page, seed: string, tour: boolean) {
    await ready(page);
    const result = await page.evaluate<number[]>(
        `(async()=>{
        const {camera:c,walker:w,renderer:r}=mote;
        const wait=async n=>{while (n-->0) await new Promise(requestAnimationFrame)};
        const key=code=>window.dispatchEvent(new KeyboardEvent('keydown',{code}));
        const atlas=document.querySelector('#atlas');
        if (mote.seed()!==${JSON.stringify(seed)} || atlas.querySelector('h2').textContent!==mote.seed())
            throw Error('wrong world loaded');
        const heights=[];
        const check=async (id)=>{
            await wait(175);
            const height=Math.hypot(...c.eye)-6371000-w.clearance;
            if (!c.walking || !(Math.abs(w.clearance-1.7)<0.09 && height>0 && height<3400))
                throw Error(id+' landing at '+height+' m, clearance '+w.clearance);
            return height;
        };
        heights.push(await check('beach'));
        mote.visit('meadow');
        heights.push(await check('meadow'));
        mote.visit('hills');
        heights.push(await check('hills'));
        if (${tour}) {
            key('Tab');
            const wheel=[...document.querySelectorAll('#sectors button')];
            wheel.find(b=>b.textContent.includes('Atlas')).click();
            const openSea=r.water.rise;
            const marks=[];
            for (const id of ['lake','fen','river','creek','lagoon','basalt','savanna','dunes','tundra','snow','beach']) {
                if (!atlas.open) throw Error('atlas closed before '+id);
                const button=atlas.querySelector('[data-biome="'+id+'"]');
                button.click();
                if (atlas.open) throw Error('atlas did not close');
                const z=await check(id);
                for (const mark of marks) {
                    const sameBasin=(id==='river' && mark.id==='lake') || (id==='creek' && mark.id==='fen');
                    const distance=Math.hypot(...mark.eye.map((v,i)=>c.eye[i]-v));
                    if (sameBasin ? Math.abs(distance-43500)>5 : distance<100000)
                        throw Error('unexpected distance from '+mark.id+' to '+id+': '+distance);
                }
                marks.push({id,eye:[...c.eye]});
                const {medium:m,rise}=r.water;
                const level = {lake:168,fen:32,river:175.8,creek:34.73,lagoon:0,basalt:0,beach:0}[id];
                if (level!==undefined && !(z>level && z<level+8 && Math.abs(m.level-level)<0.02))
                    throw Error('missed shore '+id+' ground '+z+' water '+m.level);
                if (m.fresh===1) {
                    mote.level(3);
                    await wait(3);
                    if (Math.abs(mote.oceanAt().depth+Math.hypot(...c.eye)-6371000-level)>0.02)
                        throw Error('ocean tide reached '+id);
                    mote.level(0);
                }
                if (id==='river' || id==='creek') {
                    // Survey across the channel from the dry landing, independent of the bend formula.
                    // The strongest current must be downhill and between two slower banks.
                    const swell=mote.swell();
                    mote.swell(0);
                    const speed=d=>{
                        const p=c.eye.map((v,i)=>v-m.north[i]*d);
                        const flow=mote.oceanAt(p).horizontal;
                        return -flow.reduce((t,v,i)=>t+v*m.west[i],0);
                    };
                    const speeds=Array.from({length:65},(_,i)=>speed(i));
                    const fast=Math.max(...speeds);
                    if (!(speed(0)===0 && speed(65)===0 && (id==='river' ? fast>0.9 : fast>0.3 && fast<0.8)))
                        throw Error(id+' current '+[speed(0),fast,speed(65)]);
                    // Fly to the fastest part, then ask the walker for
                    // the stored bed. A dry incision cannot pass this.
                    const middle=c.eye.map((v,i)=>v-speeds.indexOf(fast)*m.north[i]);
                    c.walking=false;
                    c.eye=middle.map(x=>x*(6371000+level+2)/Math.hypot(...middle));
                    await wait(130);
                    const depth=w.clearance+mote.oceanAt().depth;
                    if (!(depth>0.45 && depth<6)) throw Error(id+' bed depth '+depth);
                    mote.swell(swell);
                }
                if (id==='lake' && !(m.fresh===1 && rise<0.2*openSea && m.clarity>1)) throw Error('lake');
                if (id==='fen' && !(m.fresh===1 && rise<0.1*openSea && m.clarity<1)) throw Error('fen');
                if (id==='lagoon' && !(m.fresh===0 && rise<openSea && m.clarity>1)) throw Error('lagoon');
                if (id==='beach' && !(rise===openSea && Math.abs(z-heights[0])<0.01)) throw Error('return to bay');
                key('F2');
            }
            atlas.querySelector('#planet-seed').focus();
            key('KeyF');
            if (!c.walking) throw Error('typing changed the camera');
            atlas.querySelector('#roll').click();
            if (atlas.querySelector('input').value===mote.seed()) throw Error('randomise');
            atlas.close();
            key('Digit9');
            c.pitch=-0.83;
            // The shovel uses the last completed GPU ray. Wait for a
            // sand hit at this pitch after the atlas releases focus.
            const hint=()=>document.querySelector('#inventory span').textContent;
            await wait(60);
            for(let i=0;i<90 && !hint().includes('Left dig');i++) await wait(1);
            if (!hint().includes('Left dig')) throw Error('shovel at home: '+hint()+' pitch '+c.pitch+' enabled '+r.digging);
            const canvas=document.querySelector('#view');
            for(const type of ['pointerdown','pointerup'])
                canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0}));
            await wait(10);
            if (!(mote.tracks().litres>0)) throw Error('no loose sand under the shovel at home: '+hint());
        }
        return heights;
    })()`,
        120000,
    );
    if (page.trouble.length) throw Error(page.trouble.join('\n'));
    return result;
}

async function generate(page: Page, name: string) {
    await page.evaluate(`(()=>{
        window.dispatchEvent(new KeyboardEvent('keydown',{code:'F2'}));
        const atlas=document.querySelector('#atlas');
        atlas.querySelector('input').value=${JSON.stringify(name)};
        setTimeout(()=>atlas.querySelector('form').requestSubmit(),0);
    })()`);
    for (let attempt = 0; attempt < 100; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if ((await page.evaluate('new URL(location.href).searchParams.get("seed")').catch(() => null)) === name) return;
    }
    throw Error('Generate did not open ' + name);
}

export async function atlasHolds(url: string) {
    const page = await openPage(url + '?room=1.4', { width: 960, height: 600 });
    try {
        const first = await survey(page, 'Peregrine', true);
        await generate(page, 'Pacific');
        const other = await survey(page, 'Pacific', false);
        await generate(page, 'Peregrine');
        const repeat = await survey(page, 'Peregrine', false);
        const error = (values: number[]) => Math.max(...values.map((v, i) => Math.abs(v - first[i]!)));
        if (!(error(repeat) < 0.01 && Math.abs(other[2] - first[2]) > 10))
            throw Error('survey heights ' + JSON.stringify({ first, other, repeat }));
        return (
            'ten landings, two river currents, same hillside changed by ' +
            error(other).toFixed(3) +
            ' m, repeat within ' +
            (error(repeat) * 1000).toFixed(1) +
            ' mm'
        );
    } finally {
        await page.close();
    }
}
