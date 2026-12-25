/** WHY: fog must lie where cold air gathers and nowhere else, be gone by day and hold still; and the stars must be the real ones, each in
 * its true place for the hour and the latitude. The places are worked out here a second way, as a sailor would: from the hour angle. */
import { openPage, ready } from './chrome.ts';

const IN_PAGE = `
    const {camera,renderer:r,gpu:{device}}=mote, faults=[], report=[];
    const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
    const read=async texture=>{
        const {width,height}=texture, row=Math.ceil(width/32)*256;
        const out=device.createBuffer({size:row*height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
        const e=device.createCommandEncoder();
        e.copyTextureToBuffer({texture},{buffer:out,bytesPerRow:row},[width,height]);
        device.queue.submit([e.finish()]);
        await out.mapAsync(GPUMapMode.READ);
        const all=new Float16Array(out.getMappedRange()).slice();
        out.destroy();
        if(!all.every(Number.isFinite)) throw Error('a number that is none');
        const line=row/8;
        return {width,height,at:(x,y,k)=>all[4*(y*line+x)+k],all};
    };
    const past=()=>read(r.upscaler.histories[r.upscaler.flip^1]);
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], unit=a=>{const l=Math.hypot(...a);return a.map(v=>v/l)};
    const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    // The hour at which the sun rises (or sets) through this sine of its height.
    const hourOf=(sine,rises)=>{const up=unit(camera.eye);let best=9,at=0;const h=x=>{mote.time(x);return dot(up,r.look.sun)};
        for(let t=0;t<24;t+=0.1){const a=h(t),b=h(t+0.1);if((b>a)===rises&&Math.abs(a-sine)<best){best=Math.abs(a-sine);at=t;}}mote.time(at);return at;};
    const lift=metres=>{camera.walking=false;const l=Math.hypot(...camera.eye);camera.eye=camera.eye.map(v=>v/l*(l+metres));};
    const done=()=>{if(faults.length) throw Error(faults.join('; ')+'. In all: '+report.join('; '));return report.join('; ');};
`;

async function inPage(url: string, body: string): Promise<string> {
    const page = await openPage(`${url}?seed=Peregrine&room=1.2&clouds=0`, { width: 1280, height: 720 });
    try {
        await ready(page);
        const said = await page.evaluate<string>(`(async()=>{${IN_PAGE}${body}})()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return said;
    } finally {
        await page.close();
    }
}

export const fogHolds = (url: string): Promise<string> => inPage(url, `
    const near=()=>r.mist.now;
    // Which pixels the fog changes, by how high their ground stands over the lowest in view.
    const layers=async()=>{
        mote.fog(1); await wait(150);
        const a=await past(), solid=await read(r.smoothed);
        mote.fog(0); await wait(60);
        const b=await past();
        mote.fog(1);
        const v=camera.view?.()??null, f=0.5*solid.height/Math.tan((v?.fov??camera.fov)*0.5), up=unit(camera.eye);
        const right=v.right, top=v.up, ahead=v.ahead, high=Math.hypot(...camera.eye);
        const places=[];
        for(let y=4;y<solid.height;y+=6) for(let x=4;x<solid.width;x+=6) {
            const n=Math.abs(solid.at(x,y,3))/r.deep;
            if(!(n>1/4000)) continue;
            const px=(x+0.5-solid.width/2)/f, py=-(y+0.5-solid.height/2)/f, z=1/n;
            const rel=[0,1,2].map(k=>(ahead[k]+px*right[k]+py*top[k])*z);
            const h=Math.hypot(...camera.eye.map((e,k)=>e+rel[k]))-high;
            const X=Math.floor(x*a.width/solid.width), Y=Math.floor(y*a.height/solid.height);
            const la=a.at(X,Y,0)+a.at(X,Y,1)+a.at(X,Y,2), lb=b.at(X,Y,0)+b.at(X,Y,1)+b.at(X,Y,2);
            places.push([h,Math.abs(la-lb)>0.03]);
        }
        places.sort((p,q)=>p[0]-q[0]);
        const floor=places[Math.floor(places.length*0.02)][0];
        const share=(from,to)=>{const some=places.filter(p=>p[0]-floor>=from&&p[0]-floor<to);return {n:some.length,much:some.filter(p=>p[1]).length/Math.max(1,some.length)};};
        return {low:share(-50,12),high:share(95,2000),all:share(-50,5000)};
    };
    mote.visit('river'); await wait(200); lift(190); hourOf(0.1,true); camera.pitch=-0.35; camera.turn(2.6);
    await wait(120);
    const dawn=await layers();
    report.push('at sunrise it covers '+(100*dawn.low.much).toFixed(0)+' % of the valley floor and '+(100*dawn.high.much).toFixed(0)+' % of the hills ('+dawn.low.n+' and '+dawn.high.n+' places)');
    if(dawn.low.n<200||dawn.high.n<200) faults.push('the view has no valley or no hills');
    if(dawn.low.much<0.5) faults.push('the valley has too little fog');
    if(dawn.high.much>0.12) faults.push('there is fog on the hills');
    mote.runWaves(false); mote.wind(0); await wait(200);
    const x=await past(); await wait(37); const y=await past();
    let moved=0; for(let i=0;i<x.all.length;i+=4) moved+=Math.abs(x.all[i+1]-y.all[i+1]);
    moved*=255/(x.all.length/4);
    report.push('at rest '+moved.toFixed(2)+' of 255');
    if(moved>0.5) faults.push('at rest the picture trembles');
    hourOf(0.55,true); await wait(4);
    if(near()!==0) faults.push('there is fog at mid morning');
    hourOf(0.12,false); await wait(4);
    if(near()!==0) faults.push('there is fog before sunset');
    mote.visit('dunes'); await wait(200); lift(190); hourOf(0.1,true); camera.pitch=-0.3; await wait(120);
    const dry=await layers();
    report.push('in the dunes '+(100*dry.all.much).toFixed(1)+' %');
    if(dry.all.much>0.03) faults.push('there is fog in the desert');
    return done();`);

export const starsHold = (url: string): Promise<string> => inPage(url, `
    mote.fog(0); mote.trees(0); mote.grass(0);
    const deg=Math.PI/180;
    const known=[['Polaris',37.955,89.264],['Vega',279.235,38.784],['Deneb',310.358,45.280],['Altair',297.696,8.868],['Arcturus',213.915,19.182],['Capella',79.172,45.998],
        ['Antares',247.352,-26.432],['Fomalhaut',344.413,-29.622],['Achernar',24.429,-57.237],['Alpha Centauri',219.902,-60.834],['Canopus',95.988,-52.696],['Betelgeuse',88.793,7.407],['Aldebaran',68.980,16.509]];
    let found=0; const names=[];
    for(const place of ['river','fen']) {
        mote.visit(place); await wait(120); lift(400);
        for(const sine of [-0.45,-0.3]) {
            hourOf(sine,place==='fen'); await wait(30);
            const up=unit(camera.eye), lat=Math.asin(up[1]), east=unit(cross([0,1,0],up)), north=cross(up,east), sun=r.look.sun;
            // The sun's hour angle from how far west it stands, and where it stands among the stars from how far north.
            const flat=v=>unit([v[0],0,v[2]]), here=flat(up), there=flat(sun);
            const hourAngle=Math.atan2(-dot(there,east),dot(there,here));
            const amongStars=Math.PI-Math.asin(Math.tan(Math.asin(sun[1]))/Math.tan(23.44*deg));
            for(const [name,ra,de] of known) {
                const H=hourAngle+amongStars-ra*deg, d=de*deg;
                const h=Math.asin(Math.sin(lat)*Math.sin(d)+Math.cos(lat)*Math.cos(d)*Math.cos(H));
                if(h<18*deg||h>75*deg) continue;
                const e=-Math.cos(d)*Math.sin(H), n=Math.cos(lat)*Math.sin(d)-Math.sin(lat)*Math.cos(d)*Math.cos(H);
                const to=[0,1,2].map(k=>e*east[k]+n*north[k]+Math.sin(h)*up[k]);
                camera.look([...camera.eye],camera.eye.map((v,k)=>v+1e5*to[k]));
                await wait(24);
                const s=await past(), cx=s.width>>1, cy=s.height>>1;
                const light=(x,y)=>s.at(x,y,0)+s.at(x,y,1)+s.at(x,y,2);
                let most=0; for(let y=-5;y<=5;y++) for(let x=-5;x<=5;x++) most=Math.max(most,light(cx+x,cy+y));
                const around=[]; for(let i=0;i<200;i++) around.push(light(cx+Math.round(60*Math.cos(i)*(0.3+i/280)),cy+Math.round(60*Math.sin(i)*(0.3+i/280))));
                around.sort((p,q)=>p-q);
                if(most<2.2*around[100]) faults.push(name+' is not where it should be over '+place); else { found++; if(!names.includes(name)) names.push(name); }
            }
        }
    }
    report.push(found+' times a star was looked for and found: '+names.join(', '));
    if(found<10) faults.push('too few stars were up');
    // None before the ground, and none by day.
    const change=async()=>{const on=[],off=[];let solid;for(let k=0;k<3;k++){mote.stars(1);await wait(40);on.push(await past());solid??=await read(r.smoothed);if(k<2){mote.stars(0);await wait(40);off.push(await past());}}
        const a=on[0];let ground=0,sky=0;for(let y=8;y<a.height-8;y+=2)for(let x=8;x<a.width-8;x+=2){
            // It must come and go with the stars every time: ground that is still becoming finer changes too, and an edge may flicker.
            const lit=on.map(s=>s.at(x,y,1)),bare=off.map(s=>s.at(x,y,1));
            if(!(Math.min(...lit)>Math.max(...bare)+0.02&&Math.max(...lit)-Math.min(...lit)<0.01)) continue;
            const q=k=>solid.at(Math.floor(x*solid.width/a.width),Math.min(solid.height-1,Math.floor(y*solid.height/a.height)+k),3)!==0;if(q(-3)&&q(3)&&q(0))ground++;else sky++;}return {ground,sky};};
    mote.runWaves(false); mote.wind(0); camera.pitch=0.02; await wait(60);
    const dark=await change();
    if(dark.sky<30) faults.push('there are only '+dark.sky+' pixels of stars'); if(dark.ground>0) faults.push(dark.ground+' pixels of ground have stars before them');
    hourOf(0.5,true); await wait(60);
    const day=await change();
    if(day.sky+day.ground>0) faults.push('there are stars by day');
    report.push(dark.sky+' pixels with stars by night, '+dark.ground+' of them before the ground, '+(day.sky+day.ground)+' by day');
    return done();`);
