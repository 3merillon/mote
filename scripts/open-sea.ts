/** WHY: the open sea is summed by Fourier transform on the card, and a wrong transform still looks like a sea. So single waves are added up here, one by
 * one in 64 bits, and must give the same water; the heights must be those the wind makes, and as much of it white as was counted at sea.
 * It must also lie still in the world while the eye moves over it, and be no other after its clock has gone round. */
import { openPage, ready } from './chrome.ts';

export async function openSeaHolds(url: string): Promise<string> {
    const page = await openPage(url + '?seed=Peregrine&room=1.2&trees=0&grass=0&time=11', { width: 960, height: 576 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera:c,renderer:r,gpu:{device}}=mote, water=r.water, o=water.open, N=256, R=o.record;
            const {between,whiteShare}=await import('/src/world/spectrum.ts');
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const back=async(size,copy)=>{const b=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),e=device.createCommandEncoder();copy(e,b);device.queue.submit([e.finish()]);await b.mapAsync(GPUMapMode.READ);const a=b.getMappedRange().slice(0);b.destroy();return a;};
            const layer=async(texture,i)=>{const a=new Float16Array(await back(N*N*8,(e,b)=>e.copyTextureToBuffer({texture,origin:[0,0,i]},{buffer:b,bytesPerRow:N*8},[N,N])));if(!a.every(Number.isFinite)) throw Error('a number that is none');return a;};
            const told={}, set=R.set.bind(R);
            R.set=(name,v,i)=>{told[name]=typeof v==='number'?v:[...v];set(name,v,i);};

            // Out over deep water, with the clock held.
            const u=c.eye.map(v=>v/Math.hypot(...c.eye)), out=c.eye.map((v,i)=>v+1500*c.heading[i]), l=Math.hypot(...out);
            c.walking=false; c.eye=out.map(v=>v/l*(6371000+water.medium.level+12)); c.up=out.map(v=>v/l);
            await wait(120); mote.runWaves(false); await wait(10);
            if(!(told.amount>0.99)) throw Error('there is no open sea here');

            const size=told.size, weather=o.weather(), t=water.seconds, moved=[], laid=[];
            for(let i=0;i<4;i++){moved.push(await layer(o.moved,i));laid.push(await layer(o.laid,i));}
            const start=new Float32Array(await back(4*N*N*16,(e,b)=>e.copyBufferToBuffer(o.start,0,b,0,4*N*N*16)));
            let worst=0, all=0, want=0, most=0;
            const steep=[];
            for(let i=0;i<4;i++) {
                // Each wave turns a whole number of times in 4096 s. Added to its mirror image it is twice its real part.
                const m=moved[i], waves=[];
                for(let y=0;y<N;y++) for(let x=0;x<N;x++) {
                    const q=4*((i*N+y)*N+x); if(!start[q]&&!start[q+1]) continue;
                    const a=x<N/2?x:x-N, b=y<N/2?y:y-N, k=Math.hypot(a,b)*2*Math.PI/size[i];
                    waves.push([a,b,start[q],start[q+1],Math.round(Math.sqrt(9.81*k)*4096/(2*Math.PI))]);
                }
                let v=0, s=0;
                for(let k=0;k<N*N;k++){v+=m[4*k+2]**2;s+=laid[i][4*k]**2+laid[i][4*k+1]**2;}
                v/=N*N; s/=N*N;
                const sum=between(weather,Math.min(told.longest[i],size[i]),told.shortest[i]);
                for(const [x,y] of [[0,0],[17,200],[131,77],[255,3],[90,31]]) {
                    let h=0, sx=0, sy=0;
                    for(const [a,b,re,im,n] of waves) {
                        const f=2*Math.PI*((a*x+b*y)/N-n*((t/4096)%1)), p=re*Math.cos(f)-im*Math.sin(f), q=re*Math.sin(f)+im*Math.cos(f), d=Math.hypot(a,b);
                        h+=2*p; sx-=2*q*a/d; sy-=2*q*b/d;
                    }
                    const at=4*(y*N+x), off=Math.max(Math.abs(h-m[at+2]),Math.abs(sx-m[at]),Math.abs(sy-m[at+1]))/Math.sqrt(v);
                    worst=Math.max(worst,off);
                }
                all+=v; want+=sum.height; steep.push(s/sum.slope);
                // Laid out by place, the water that was carried here must have the height it brought.
                let wrong=0;
                const look=(x,y)=>{const a=Math.floor(x),b=Math.floor(y),f=x-a,g=y-b,q=(p,w)=>laid[i][4*((w&255)*N+(p&255))+2];return (q(a,b)*(1-f)+q(a+1,b)*f)*(1-g)+(q(a,b+1)*(1-f)+q(a+1,b+1)*f)*g;};
                for(let k=0;k<4000;k++){const x=k*97%N,y=k*61%N,q=4*(y*N+x);wrong+=(look(x+m[q]/size[i]*N,y+m[q+1]/size[i]*N)-m[q+2])**2;}
                most=Math.max(most,Math.sqrt(wrong/4000/v));
            }
            if(worst>0.02) throw Error('the card adds the waves up wrongly by '+worst.toFixed(3)+' of their height');
            const high=Math.sqrt(all/want);
            if(Math.abs(high-1)>0.12) throw Error('the waves stand '+high.toFixed(2)+' times as high as this wind makes them');
            if(steep.some(v=>v<0.7||v>1.3)) throw Error('the squares are '+steep.map(v=>v.toFixed(2)).join(', ')+' times as steep as they should be');
            if(most>0.12) throw Error('laid out by place the water is off by '+most.toFixed(2)+' of its height');

            // The eye moves: a place in the world keeps its water. As the shaders look it up, in metres from the eye.
            const seen=(p,w)=>{let h=0;for(let i=0;i<3;i++){const x=((w.at_x[i]+p[0]/size[i])%1+1)%1*N,y=((w.at_y[i]+p[1]/size[i])%1+1)%1*N,a=Math.floor(x),b=Math.floor(y),f=x-a,g=y-b,q=(s,z)=>laid[i][4*((z&255)*N+(s&255))+2];h+=(q(a,b)*(1-f)+q(a+1,b)*f)*(1-g)+(q(a,b+1)*(1-f)+q(a+1,b+1)*f)*g;}return h;};
            const was=JSON.parse(JSON.stringify(told)), eye=[...c.eye], far=Math.hypot(...eye);
            let slid=0;
            for(const walk of [0.4,7,300]) {
                for(let k=0;k<20;k++){const e=c.eye.map((v,i)=>v+c.heading[i]*walk/20),h=Math.hypot(...e);c.eye=e.map(v=>v/h*far);await wait(1);}
                await wait(3);
                for(let k=0;k<200;k++){const p=[k*37%101-50,k*53%97-48],to=eye.map((v,i)=>v+p[0]*was.x[i]+p[1]*was.y[i]-c.eye[i]),q=['x','y'].map(n=>to.reduce((s,v,i)=>s+v*told[n][i],0));slid=Math.max(slid,Math.abs(seen(p,was)-seen(q,told)));}
            }
            if(slid>0.02) throw Error('the sea slides under the eye: a place changes by '+slid.toFixed(3)+' m');

            // A thousand turns of the clock later, after seven weeks, it is the same sea.
            water.seconds=t+4096*1000; await wait(6);
            const later=await layer(o.moved,1); let aged=0; for(let k=0;k<later.length;k++) aged=Math.max(aged,Math.abs(later[k]-moved[1][k]));
            if(aged>0.02) throw Error('after 1000 turns of its clock the sea is another, by '+aged.toFixed(3)+' m');
            water.seconds=t; await wait(3);

            // White water: as much as Monahan and O'Muircheartaigh counted, within the factor their own counts are apart.
            mote.runWaves(true);
            const said=[];
            for(const wind of [5,10]) {
                mote.seaWind(wind); await wait(1100);
                let white=0; for(let n=0;n<3;n++){await wait(120);for(const i of [0,1]){const a=await layer(o.laid,i);for(let k=3;k<a.length;k+=4) white+=a[k]>0.25;}} white/=3*N*N;
                const law=whiteShare(wind); said.push((100*white).toFixed(2)+' % white at '+wind+' m/s (counted: '+(100*law).toFixed(2)+')');
                if(white<law/3||white>law*3) throw Error(said.pop());
            }
            return 'five places on each square to '+(100*worst).toFixed(1)+' % of the waves; '+high.toFixed(2)+' times as high as the law, '+steep.map(v=>v.toFixed(2)).join(', ')+' as steep; laid out to '+(100*most).toFixed(0)+' %; a place keeps its height to '+(1000*slid).toFixed(1)+' mm as the eye moves, and after 1000 turns of the clock to '+(1000*aged).toFixed(1)+' mm; '+said.join(', ');
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}
