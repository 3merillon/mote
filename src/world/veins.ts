// Regional petrification follows the skeleton, including the small forks.
// Each record controls jointing, bedding, longitudinal splits, remaining
// wood, droop per ten km, and thickness along a run, in the local frame.
import type { Rock, RockName } from './rocks.ts';

export const habit = {
    granite: [.98,.09,.03,.16, 1.36,1.22], // granite, heavy and rent into massive tors
    gneiss: [.56,.88,.23,.44, .51,1.08], // gneiss, folded ribs
    slate: [.32,.97,.06,.29, .72,.84], // slate blades
    limestone: [.65,.34,.24,.42, .22,1.09], // limestone
    sandstone: [.10,.24,.30,1.0, 0,1],     // sandstone heart
    basalt: [.90,.14,.78,.15, 1.03,1.18], // basalt
    syenite: [.75,.19,.23,.42, .75,1.12], // syenite
    serpentinite: [.15,.35,.68,.70,-.55,1],   // serpentinite
    shale: [.23,.92,.20,.35,1.14,.94], // shale
    dolomite: [.83,.54,.15,.29, .37,1.09], // dolomite
    redbeds: [.26,.82,.24,.58, .35,1.02], // redbeds
    andesite: [.80,.27,.50,.18,-.59,1.07], // andesite
    organpipe: [.54,.02,1.0,.04,-1.9,1.14], // organ pipes
    marl: [.11,.10,.87,.18, 1.7,1.01], // marl
    ironstone: [.71,.20,.77,.36, 1.2,1.27], // ironstone
    travertine: [.45,.68,.30,.37,-.84,1.05], // travertine
} as const satisfies Record<RockName, readonly [number,number,number,number,number,number]>;

// Keep a small colour and mechanical field in the tree frame. A distance
// query per grain of sand would otherwise need to revisit the whole crown.
// RGB weights select the relief and pigment together. Alpha protects
// the dead fan, including where a live bough runs close to its tips.
const channel = { iron:0, gneiss:1, serpentinite:2 } as const;
export type Vein = keyof typeof channel;
export interface VeinSpan { from: Vein; to: Vein; along: number; span: number }

// Each of four slabs covers [-128,96] x [-12,148] x [-72,72] km.
const X=112,Y=80,Z=72,N=X*Y*Z;
export function veins(device: GPUDevice, data: Float32Array, rocks: Record<RockName,Rock>, growth: readonly (VeinSpan | undefined)[]) {
    const texture = device.createTexture({label:'Petrification',dimension:'3d',size:[X,Y,4*Z],
        format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
    const best=new Float32Array(N).fill(1e5), next=best.slice();
    const one=new Uint8Array(N).fill(4), two=one.slice();
    const clip=(x:number,max:number)=>Math.max(0,Math.min(max,x));
    // Third slab is geometric. Record cross-section offset and radius
    // independently of the stone occupying either side of a fork.
    const flow=new Uint8Array(4*N);
    const mask=new Uint8Array(4*N);
    const granite=rocks.granite.id;
    const signed=(v:number)=>Math.round(127.5+127.5*Math.max(-1,Math.min(v,1)));
    let kind=4;
    for(let j=0;j<data.length;j+=8) {
        const ar=data[j+3]!, br=data[j+7]!;
        if(ar<0){kind=br&15;continue;}
        if(!ar) break;
        const ax=data[j]!,ay=data[j+1]!,az=data[j+2]!;
        const dx=data[j+4]!-ax,dy=data[j+5]!-ay,dz=data[j+6]!-az;
        const inv=1/(dx*dx+dy*dy+dz*dz);
        const outside=Math.max(ar,br)+7;
        const trail=growth[j/8];
        const low=(x:number,d:number,o:number)=>Math.max(0,Math.floor((x+Math.min(0,d)+o-outside)*.5));
        const high=(x:number,d:number,o:number,n:number)=>Math.min(n,Math.ceil((x+Math.max(0,d)+o+outside)*.5));
        const x0=low(ax,dx,128), x1=high(ax,dx,128,X), y0=low(ay,dy,12),y1=high(ay,dy,12,Y);
        for(let z=low(az,dz,72);z<high(az,dz,72,Z);z++) for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
            const i=x+X*(y+Y*z);
            const u=x*2-127-ax,v=y*2-11-ay,w=z*2-71-az;
            const t=clip((u*dx+v*dy+w*dz)*inv,1);
            const dist=Math.sqrt((u-dx*t)**2+(v-dy*t)**2+(w-dz*t)**2)-ar-t*(br-ar);
            // Protect the full granite envelope. Its halo is wider than
            // the registration warp, so filtering cannot stain a dead tip.
            if (kind===granite && dist<2.8) mask[4*i+3]=255;
            if(dist<best[i]!){
                const at=4*i;
                mask[at]=mask[at+1]=mask[at+2]=0;
                if(trail && kind!==granite) {
                    const u=clip((trail.along+t*trail.span-0.14)/0.72,1);
                    const weight=Math.round(255*u*u*(3-2*u));
                    mask[at+channel[trail.from]]=255-weight;
                    const end=at+channel[trail.to];
                    mask[end]=mask[end]!+weight;
                }
                if(kind!==one[i]){next[i]=best[i]!;two[i]=one[i]!;}
                best[i]=dist;one[i]=kind;
                const radius=ar+t*(br-ar), scale=1/(radius+2);
                flow[4*i]=signed((u-dx*t)*scale);
                flow[4*i+1]=signed((v-dy*t)*scale);
                flow[4*i+2]=signed((w-dz*t)*scale);
                flow[4*i+3]=Math.round(255*clip(radius/16,1));
            }else if(kind!==one[i] && dist<next[i]!){next[i]=dist;two[i]=kind;}
        }
    }
    // Edits to the mineral palette only upload the other two slabs.
    device.queue.writeTexture({texture,origin:[0,0,2*Z]},flow,{bytesPerRow:4*X,rowsPerImage:Y},[X,Y,Z]);
    device.queue.writeTexture({texture,origin:[0,0,3*Z]},mask,{bytesPerRow:4*X,rowsPerImage:Y},[X,Y,Z]);
    const pixels=new Uint8Array(8*N);
    function refresh(table:Record<RockName,Rock>){
        const values:number[][]=[];
        for(const name of Object.keys(habit) as RockName[]){
            const r=table[name];
            const tint=r.light.map((l,k)=>Math.min(1,2*(l*.55+r.dark[k]!*.45)));
            values[r.id]=[...habit[name].slice(0,4),...tint,r.speckle];
        }
        for(let i=0;i<N;i++){
            const a=values[one[i]!]!,b=values[two[i]!]!;
            const f=clip((next[i]!-best[i]!)/3.2,1);
            const w=.5*(1-f*f*(3-2*f));
            for(let k=0;k<8;k++) pixels[i*4+k+(k<4?0:4*N-4)]=Math.round(255*(a[k]!+(b[k]!-a[k]!)*w));
        }
        device.queue.writeTexture({texture},pixels,{bytesPerRow:4*X,rowsPerImage:Y},[X,Y,Z*2]);
    }
    refresh(rocks);
    return {bindings:[texture.createView(),sampler] as const,refresh,texture};
}
