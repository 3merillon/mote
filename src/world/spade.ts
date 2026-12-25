/** WHY: turn the walker's ground samples into alternating steps and the
 * visible ground under the centre dot into a shovel contact. */
import { Pools } from './pools.ts';
import { incoming } from './swell.ts';
import type { Camera, Vec3 } from '../camera.ts';
import type { Renderer } from '../gpu/frame.ts';
import type { Water } from '../gpu/water.ts';
import type { Gpu } from '../gpu/device.ts';
import { sandMap } from '../gpu/sand.ts';
import { Sand, LEFT, BACK, SIDE, SCALE, type Layer } from './sand.ts';
import { SOILS, wetness, type Soil } from './soils.ts';
import { around, bank, from as placeOf, local, moved } from './tread.ts';
import { RADIUS } from './ground.ts';

const HALF = SIDE/SCALE/2;
const EDGE = 5;                 // metres from the edge of the square where it is moved on
const KEEP_SHAPED = 110;        // metres within which walking leaves a sculpted square where it is

const inside = (x: number, z: number) => x>=LEFT+1 && x<=LEFT+2*HALF-1 && z>=BACK+1 && z<=BACK+2*HALF-1;
function onBank(x: number, y: number, z: number) {
    return x>=LEFT+1 && x<=LEFT+SIDE/SCALE-1 && z>=BACK+1 && z<=BACK+SIDE/SCALE-1 && y>=-1.3 && y<=3.5;
}
function nearBank(p: Vec3) {
    const [x,y,z] = local(bank,p);
    return x>=LEFT+2 && x<=LEFT+SIDE/SCALE-2 && z>=BACK+2 && z<=BACK+SIDE/SCALE-2 && y>=-1.3 && y<=3.5;
}

export function spade(gpu: Gpu, renderer: Renderer, camera: Camera, sea: Water, cover: number, release: () => void) {
    const sand = new Sand();
    const pools = new Pools();
    const rim = new Float32Array(64);
    const map = sandMap(gpu);
    const { upload } = map;
    const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
    let action: 'dig' | 'pour' | undefined, next = 0;
    let last: { x:number; z:number } | undefined;
    type Boulder = Renderer['rubble'][number];
    const damage=new Map<string,number>();
    let body:Boulder|undefined;
    let stone: { at:Vec3; normal:Vec3; colour:Vec3 } | undefined;
    let aim: { x:number; y:number; z:number; wet:number; dx:number; dz:number; soil:Soil } | undefined;
    let offSquare: { at:Vec3; soil:Soil } | undefined;
    let hasRim = false;
    const stop = () => { action = undefined; };
    const equip = (on: boolean) => {
        stop();
        release();
        aim = undefined;
        offSquare = undefined;
        stone = undefined;
        renderer.digging = on;
    };
    // Metres above the nearest water: the tide on the beach, the river or the lake inland.
    const above = (y: number) => !sea.enabled ? 1e3 : map.frame===bank ? y-sea.level : y-sea.medium.level;
    // The beach has a square of its own that lies still. Elsewhere one goes with the walker, laid at the first soft step.
    let beach: Layer | undefined, laid = 0;
    const layAt = (p: Vec3, soil: Soil, forced = false) => {
        const old = map.frame;
        const [a,b,c] = local(old,p);
        if (!forced && sand.shaped && Math.hypot(a-LEFT-HALF,b,c-BACK-HALF)<KEEP_SHAPED) return;
        if (nearBank(p)) {
            if (old===bank) return;
            map.lay(bank);
            sand.swap(beach);
            beach = undefined;
        } else {
            const off = [a-LEFT-HALF,c-BACK-HALF];
            const most = Math.max(Math.abs(off[0]!),Math.abs(off[1]!));
            if (old!==bank && most<HALF-EDGE && Math.abs(b)<old.reach-6) return;
            if (old!==bank && most<2*HALF && (!sand.shaped || !forced)) {
                const go = off.map(v => Math.round(v*SCALE));
                // Prints are measured from the ground, so the plane may follow the walker up a slope.
                map.carry(go[0]!,go[1]!,moved(old,go[0]!,go[1]!,b));
                sand.carry(go[0]!,go[1]!);
                for (const m of marks) { m.x-=go[0]!/SCALE; m.z-=go[1]!/SCALE; }
                if (last) last = { x:last.x-go[0]!/SCALE, z:last.z-go[1]!/SCALE };
            } else {
                map.lay(around(p,soil.dark,soil.rough));
                const off_ = sand.swap();
                if (old===bank) beach = off_;
                marks.length = 0;
                last = undefined;
            }
        }
        aim = undefined;
        offSquare = undefined;
        hasRim = false;
        laid = performance.now();
    };
    function stroke() {
        if (!aim && offSquare && action && (action==='dig' || sand.litres>0.001)) {
            const target = offSquare;
            layAt(target.at,target.soil,true);
            const [nx,ny,nz] = local(map.frame,target.at);
            const high = map.frame===bank ? ny : ny+Math.hypot(...map.frame.root)/256-RADIUS;
            aim = { x:nx, y:ny, z:nz, soil:target.soil, wet:wetness(target.soil,above(high+sand.height(nx,nz))), dx:0, dz:0 };
        }
        if (action && aim && (action==='dig' || sand.litres>0.001)) {
            if (hasRim) sand.protect(aim,aim.y,rim);
            if (sand.apply(action,aim,0,upload)) {
                map.strike=true;
                if (map.frame===bank) pools.survey(aim.x,aim.z);
            }
        }
        next = performance.now()+145;
    }
    window.addEventListener('pointerdown', e => {
        if (!renderer.digging || e.target!==canvas || (e.button!==0 && e.button!==2)) return;
        // Let the first left click capture the mouse for aiming. A
        // right click belongs to the shovel even beside a dropped cloth.
        if (e.button===2) e.stopImmediatePropagation();
        // Only a deliberate tap can strike stone. Sweeping a held
        // shovel from sand onto a boulder never strikes it.
        if (stone) {
            if (e.button!==0 || renderer.fracture===0) return;
            if (body && renderer.rubble.length<4) {
                if (renderer.rubble.some(b=>b.key===body!.key)) return;
                const hits=(damage.get(body.key) ?? 0)+1;
                damage.set(body.key,hits);
                if (hits>=strength(body)) {
                    renderer.rubble.push(body);
                    const span=Math.max(Math.hypot(...body.long),Math.hypot(...body.short),body.height);
                    sand.unprotect(body.centre[0],body.centre[2],span*1.35+0.25);
                    map.strike=map.changed=true;
                    return;
                }
            }
            if (blocked(stone.at)) return;
            const { at,normal }=stone;
            const scars=renderer.scars;
            const index=scars.findIndex(s=>Math.hypot(s.at[0]-at[0],s.at[1]-at[1],s.at[2]-at[2])<0.075);
            const hit=index<0 ? {at,normal,blows:0} : scars.splice(index,1)[0]!;
            hit.blows=Math.min(4,hit.blows+1);
            scars.unshift(hit);
            if (scars.length>4) scars.pop();
            if (scars.length>0 && hit.blows===4 && !blocked(hit.at)) {
                renderer.cuts.push({at:hit.at,normal:hit.normal,colour:stone.colour,radius:radius(),owner:body?.key});
                map.strike=map.changed=true;
            }
            return;
        }
        action = e.button===0 ? 'dig' : 'pour';
        stroke();
    },true);
    window.addEventListener('pointerup',stop,true);
    window.addEventListener('pointercancel',stop,true);
    window.addEventListener('blur',stop);
    document.addEventListener('pointerlockchange',stop);
    // Sample the same incident waves as the camera. Limit work to recent
    // footfalls. Only moving water transports the loose lip of each print.
    const marks: { x:number; z:number; y:number; p:Vec3; foot:Vec3; soil:Soil; remaining:number }[] = [];
    let rinsed = 0, settled = 0;
    const hear = (rays: Float32Array, from: Vec3) => {
        if (!cover || document.documentElement.dataset.ready!=='true') return;
        const now = performance.now();
        if (now>=settled) {
            sand.tick(upload);
            settled = now+1000/90;
        }
        if (sea.enabled && sea.running && sea.medium.fresh<0.5 && sea.seconds-rinsed>=0.12 && sand.wash>0 && sea.rise>0) {
            rinsed = sea.seconds;
            for (let i=marks.length-1;i>=0;i--) {
                const m=marks[i]!;
                if (m.y>sea.level+sea.rise) continue;
                const wave=incoming(m.p,sea.seconds);
                const scale=sea.swell*Math.min(1,sea.waves);
                if (sea.level+wave.height*scale<m.y) continue;
                const strength=Math.min(1,0.36+scale*Math.abs(wave.speed));
                sand.rinse(m.x,m.z,strength,upload);
                m.remaining-=strength*sand.wash;
                if (m.remaining<=0) marks.splice(i,1);
            }
        }
        if (renderer.digging && now>laid+120) {
            // Spare components of the first two rays hold hit and slope.
            const x=rays[1]!, y=rays[2]!, z=rays[3]!;
            const inSquare = map.frame===bank ? onBank(x,y,z) : inside(x,z) && Math.abs(y)<map.frame.reach-2;
            stone = map.frame===bank && rays[7]!<0 && onBank(x,y,z) ? { at:[x,y,z],normal:[rays[9]!,rays[10]!,rays[11]!],colour:[rays[13]!,rays[14]!,rays[15]!] } : undefined;
            body=undefined;
            if (stone && rays[33]!>=17 && rays[33]!<=22) {
                const triple=(i:number):Vec3=>[rays[i]!,rays[i+1]!,rays[i+2]!];
                const cell=triple(17),size=rays[33]!;
                body={key:[size,...cell].join('/'),cell,size,centre:triple(21),long:triple(25),short:triple(29),
                    height:rays[34]!,colour:stone.colour};
            }
            const soil = SOILS[rays[7]!-1];
            const high = map.frame===bank ? y : y+Math.hypot(...map.frame.root)/256-RADIUS;
            aim = soil && inSquare ? {x,y,z,soil,wet:wetness(soil,above(high+sand.height(x,z))),dx:rays[5]!,dz:rays[6]!} : undefined;
            offSquare = soil && !inSquare && (x || y || z) ? { at:placeOf(map.frame,x,y,z), soil } : undefined;
            if (aim) {
                for (let j=0;j<64;j++) {
                    const slot=2+Math.floor(j/3);
                    rim[j]=rays[4*(slot<12 ? slot : slot+1)+1+j%3]!;
                }
                hasRim = true;
            } else {
                hasRim = false;
            }
            if (action && now>=next) stroke();
        }
        const centre=12*4;
        let x=rays[centre+1]!, y=rays[centre+2]!, z=rays[centre+3]!;
        let soil: Soil | undefined = x || y || z ? SOILS[0] : undefined;
        const drop=rays[centre]!;
        const under=from.map(v=>v*(1+drop/Math.hypot(...from))) as Vec3;
        const active = camera.walking && drop<0 && drop>-3;
        if (soil) {
            if (active) layAt(under,soil);
            if (map.frame!==bank) {
                [x,,z]=local(map.frame,under);
                y=Math.hypot(...under)-RADIUS;
                map.frame.dark+=0.06*(soil.dark-map.frame.dark);
                map.frame.rough+=0.06*(soil.rough-map.frame.rough);
            }
        } else if (active) {
            // Away from the beach the card names the ground, and its place is worked out here, where numbers are long enough.
            soil=SOILS[rays[24*4+3]!-1];
            if (soil) {
                layAt(under,soil);
                [x,,z]=local(map.frame,under);
                y=Math.hypot(...under)-RADIUS;
                if (map.frame===bank) soil=undefined;
                else {
                    // One look for the whole square. It leans to what is trodden now, too slowly to see.
                    map.frame.dark+=0.06*(soil.dark-map.frame.dark);
                    map.frame.rough+=0.06*(soil.rough-map.frame.rough);
                }
            }
        }
        const dry = map.frame===bank ? onBank(x,y,z) : inside(x,z);
        if (!camera.walking || !soil || !dry || above(y)<-0.35) {
            last=undefined;
            return;
        }
        if (last) {
            const dx=x-last.x, dz=z-last.z, d=Math.hypot(dx,dz);
            if (d<0.64) return;
            if (d<1.8) {
                const right = sand.prints%2===1;
                const offset = (right ? 0.092 : -0.092)/d;
                const at={x:x+offset*dz,z:z-offset*dx,soil,wet:wetness(soil,above(y)),dx:0,dz:0};
                if (sand.apply(right ? 'right' : 'left',at,Math.atan2(dx,dz)+(right ? 0.10 : -0.10),upload)) {
                    marks.push({x:at.x,z:at.z,y,p:from,foot:under,soil,remaining:22});
                    if (marks.length>96) marks.shift();
                }
            }
        }
        last={x,z};
    };
    const radius=()=>0.157*Math.sqrt(renderer.fracture);
    function blocked(point: Vec3) {
        return renderer.cuts.length>=8 || renderer.cuts.some(c=>
            Math.hypot(...c.at.map((x,i)=>x-point[i]!))<0.78*(radius()+c.radius));
    }
    const strength=(b:Boulder)=>Math.min(16,5+Math.round(4*Math.hypot(...b.long)));
    function rockHint() {
        if (!renderer.fracture) return 'Rock fracture off · 9 to stow';
        if (body && renderer.rubble.length<4) {
            const hits=damage.get(body.key) ?? 0;
            if (hits>=strength(body)) return 'Boulder split · 9 to stow';
            if (hits>=4 || blocked(stone!.at)) return 'Tap left to split boulder · '+hits+'/'+strength(body);
        }
        if (renderer.cuts.length>=8) return 'Eight cuts made · 9 to stow';
        const point=stone!.at;
        const near=(p:Vec3)=>Math.hypot(...p.map((x,i)=>x-point[i]!));
        if (blocked(point)) return 'Broken face · Aim at a fresh edge';
        const count=renderer.scars.find(s=>near(s.at)<0.075)?.blows ?? 0;
        return 'Tap left to strike rock · '+count+'/4 · 9 to stow';
    }
    const hint = () => !renderer.digging ? '' : stone ? rockHint() : !(aim || offSquare) ? 'Aim at soft ground nearby · 9 to stow'
        : 'Left dig · Right pour · '+sand.litres.toFixed(1)+' L · 9 to stow';
    /** The prints still in reach of the waves or the walker: how deep, and where they are deepest. */
    const trail = () => marks.map(m => {
        let least = 0, x = m.x, z = m.z;
        for (let i=-12;i<=12;i++) for (let j=-12;j<=12;j++) {
            // In the middle of a pad, not at the tip of a toe.
            const h = Math.min(...[[0,0],[2,0],[-2,0],[0,2],[0,-2]].map(([a,b])=>-sand.height(m.x+(i+a!)/SCALE,m.z+(j+b!)/SCALE)));
            if (h>least) { least=h; x=m.x+i/SCALE; z=m.z+j/SCALE; }
        }
        return { soil:m.soil.name, deep:-sand.height(x,z), at:placeOf(map.frame,x,local(map.frame,m.foot)[1],z) };
    });
    return { sand, pools, trail, equip, stop, hint, hear, toggle: () => equip(!renderer.digging) };
}
