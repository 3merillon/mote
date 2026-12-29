// Tree-local kilometres, in skeleton order (north, height, east).
import type { Vec3 } from '../camera.ts';
import { site } from './tree-site.ts';

export const stump: Vec3 = [18.26,53.44,8.97];
export const cutAxis: Vec3 = [.36,.34,.87];
export type Knot = [number,number,number,number];

// old_tree bends the evaluation point before looking it up in the skeleton.
// Keep the two matching cuts in physical space, including at low altitude.
export function bent([x,y,z]: Vec3,r: number): Knot {
    const p = [x,y,z];
    const q = p.map((v,i) => {
        const a=p[(i+1)%3]!, b=p[(i+2)%3]!, s=Math.sin(.24*a+.17*b);
        return v+[.86,.39,.85][i]!*s+.24*Math.cos(.84*b+.19*v+s);
    });
    return [q[0]!,q[1]!,q[2]!,r];
}

export interface Fall {
    base: Vec3;
    axis: Vec3;
    branches: number[];
}

// Sample the heel, belly, elbow, nose and one fork of the same rigid limb.
// The radii decrease along it. The end turns into the earth.
const supports = [[0,0],[5,0],[10,.15],[15,.95],[19,2.3],[24,5.9],[20,-5.1]] as const;
const trials = 36;
function candidates(i: number) {
    const spin = Math.atan2(stump[2],stump[0]) + .24*Math.sin(2.4*i+4*site.up[1]);
    const run = Math.hypot(stump[0],stump[2]) + stump[1]*(.56+.27*((i*.61803399+.37)%1));
    const x=run*Math.cos(spin), z=run*Math.sin(spin);
    const turn=spin+1.12+.48*Math.sin(1.71*i+6*site.up[2]);
    const u=Math.cos(turn), v=Math.sin(turn);
    const at=(t:number, side:number): [number,number] => [x-t*u+side*v,z-t*v-side*u];
    return {x,z,u,v,at};
}

// Include the detached runs in the same mineral atlas as the standing
// granite, without using any of the crown's 512 uniform slots.
export function withFall(skeleton: Float32Array, fall: Fall): Float32Array {
    const {axis:[u,g,v],base:[x,y,z],branches:b}=fall;
    const all=new Float32Array(skeleton.length+8+b.length);
    all.set(skeleton);
    let start=0;
    while(start<skeleton.length && skeleton[start+3]!==0)start+=8;
    all[start+3]=-(1+b.length/8);
    all[start+7]=0; // granite
    for(let j=0;j<b.length;j+=4) {
        const t=b[j]!, h=b[j+1]!, s=b[j+2]!;
        all.set([x-t*u+s*v,y-t*g+h,z-t*v-s*u,Math.abs(b[j+3]!)],start+8+j);
    }
    return all;
}

export function soundings() {
    const samples = new Float32Array(4*trials*supports.length);
    for(let i=0;i<trials;i++) {
        const {at}=candidates(i);
        supports.forEach(([t,s],j)=>samples.set(at(t,s),4*(i*supports.length+j)));
    }
    return samples;
}

export function restLimb(samples: Float32Array): Fall {
    let best=Infinity, result: Fall | undefined;
    for(let i=0;i<trials;i++) {
        const {x,z,u,v,at}=candidates(i);
        const floor=supports.map((_,j)=>samples[4*(i*supports.length+j)+2]!);
        // Settle two separated bearing points, reject sites with a ledge
        // through the middle, a dangling fork or a buried cross section.
        const y=floor[0]!+3.12;
        const grade=(floor[4]!+2.15-y)/19;
        let cost=3*Math.abs(grade);
        for(let j=0;j<supports.length;j++) {
            const [t]=supports[j]!;
            const gap=y+grade*t-floor[j]!-(3.12-.051*t);
            cost+=gap*gap;
            const [a,b]=at(t,supports[j]![1]);
            cost+=Math.max(0,45-Math.hypot(a,b));
        }
        if(!(cost<best)) continue;
        best=cost;
        // Build the fork in its own frame. Only the weight-bearing ends
        // turn down to meet their local shelf. Other snags stand clear.
        const branches: number[]=[];
        const limb=(...points:Knot[])=>{
            for(let k=1;k<points.length;k++)branches.push(...points[k-1]!,...points[k]!);
        };
        const toe=(k:number,r:number):Knot=>{
            const [t,s]=supports[k]!;
            return [t,floor[k]!-y-t*grade+.12*r,s,r];
        };
        const elbow:Knot=[8,.93,-.34,2.49], crotch:Knot=[14,1.2,1.35,1.92];
        const high:Knot=[16,5.42,-3.3,.94], split:Knot=[12,3.6,5.8,1.06];
        limb([-1.8,0,0,3.24],[4,.28,-.1,2.83],elbow,crotch,[19,.65,2.3,1.55],toe(5,.72));
        limb([6,.17,0,1.64],[9,2.34,3.1,1.31],split,[14.9,4.42,9.5,.58],[17,5.94,10.2,.27]);
        limb(split,[12.6,6.1,6.2,.56],[11.8,7.8,7.1,.26]);
        limb([11,.9,.24,1.48],[14,2.4,-2.8,1.26],high,[19.4,7.8,-3.1,-.53]);
        limb(high,[16.7,5.1,-6.3,.55],[18.5,6.6,-8.1,.19]);
        limb(crotch,[16,.75,-2.1,1.33],toe(6,.8));
        limb([19,.65,2.3,1.04],[23.5,2.47,1.4,.69],[27.2,3.4,2.7,.32]);
        // Negative tip radii mark a torn end. A lower fork braces the
        // heavy heel, leaving daylight under the bowed middle.
        limb([3.6,0,-.3,1.38],[5.2,-1.18,-2.55,1.02],[6.6,-3.25,-3.41,.72]);
        limb([4,.37,.85,1.21],[4.93,2.7,2.84,.97],[4.1,4.49,3.79,-.69]);
        limb([4.85,2.83,2.84,.61],[6.6,3.67,3.11,.36],[7.73,5.64,3.03,-.19]);
        limb([12.6,6.1,6.2,.45],[15,7.35,6.32,.38],[16.33,9.11,5.78,-.17]);
        limb([14.9,4.42,9.5,.41],[16.56,4.17,10.44,-.25]);
        limb([18.1,6.91,-3.1,.42],[20.41,6.7,-3.94,.26],[22.26,7.64,-4.21,-.14]);
        limb([16.7,5.1,-6.3,.32],[17.8,4.82,-7.86,-.22]);
        limb([23.5,2.47,1.4,.46],[24.1,4.18,1.36,.33],[25.2,5.64,.11,-.18]);
        limb([14,2.4,-2.8,.76],[12.61,4.56,-3.55,.49],[12.95,6.83,-4.37,-.28]);
        if(branches.length!==8*36)throw Error('Mismatched bough uniform');
        result={base:[x,y,z],axis:[u,-grade,v],branches};
    }
    if(!result) throw Error('No finite resting place for the fallen limb');
    return result;
}
