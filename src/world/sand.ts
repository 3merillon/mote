/** WHY: keep the loose top layer of the bank independent of the lifetime of
 * terrain bricks. Positions are in metres across and along the bay. A shovel
 * moves volume, a foot compresses part of it and pushes the rest to the rim. */
export const SIDE = 2560;
export const POOL_SIDE = SIDE/4;
export const SCALE = 80;
export const LEFT = -36, BACK = -37;
const LITRES = 1000/(SCALE*SCALE);
const LIMIT = 0.48;
const REACH = 76;
const CHAMFER_R = 124;
const CHAMFER_W = 2*CHAMFER_R+1;
import { SOILS, mix, type Soil } from './soils.ts';
export type Stroke = 'dig' | 'pour' | 'left' | 'right';
export interface Contact { x: number; z: number; wet: number; dx: number; dz: number; soil?: Soil }
type Upload = (x: number, z: number, side: number, data: Float16Array<ArrayBuffer>, strike?: boolean) => void;

// A mirrored bare sole. The arch takes little load on the inside. The ball
// of the foot and heel sink further than the five separate toe pads.
function sole(u: number, v: number) {
    const pad = (x: number, y: number, a: number, b: number) => 1-((u-x)/a)**2-((v-y)/b)**2;
    let pressure = Math.max(pad(0,-0.082,0.039,0.055), 0.78*pad(0.016,-0.013,0.027,0.087),
        pad(-0.003,0.045-u*0.25,0.054,0.042));
    for (let toe=0; toe<5; toe++) {
        pressure = Math.max(pressure, 0.86*pad(-0.043+toe*0.024,0.116-toe*toe*0.0023,
            toe ? 0.011 : 0.016, 0.021-toe*0.002));
    }
    return pressure;
}

type Patch = { cx: number; cz: number; at: Contact; left: number };
export interface Layer { bed?: Float32Array; walls?: Uint8Array; rockCap?: Uint8Array; shaped?: boolean; loose: Patch[] }

export class Sand {
    litres = 0;
    prints = 0;
    depth = 1;
    wash = 1;
    shaped = false;
    /** Slope that dry beach sand holds. Every other ground is steeper or flatter by as much as it differs from this. */
    repose = 0.64;
    /** What the shovel carries. */
    private load: Soil = SOILS[0]!;
    private loose: Patch[] = [];
    private bed?: Float32Array;
    // Where the survey meets rigid stone or rises sharply beside the blade,
    // pin the seam and bank both cuts and piles smoothly at the angle of repose.
    private walls?: Uint8Array;
    private rockCap?: Uint8Array;
    private readonly rh = new Float32Array(64);
    private readonly rd = new Float32Array(64);
    private readonly rs = new Float32Array(64);
    private readonly chamfer = new Uint16Array(CHAMFER_W*CHAMFER_W);
    protect(at:Contact,base:number,rim:Float32Array) {
        const { rh, rd, rs, chamfer } = this;
        for (let k=0;k<64;k++) {
            const val=rim[k]!;
            const q=Math.round(val/100);
            rh[k]=val-q*100;
            rd[k]=q>=21 ? 0.76-(q-20)/100 : 0.85;
            rs[k]=q===10 ? 1 : 0;
        }
        const cx=Math.round((at.x-LEFT)*SCALE), cz=Math.round((at.z-BACK)*SCALE);
        const u0=(Math.floor(at.x*5)-3-LEFT*5)*16, v0=(Math.floor(at.z*5)-3-BACK*5)*16;
        const gain=1/Math.max(1,Math.hypot(at.dx,at.dz)/0.32);
        let hasRock = false;
        chamfer.fill(60000);
        for (let dv=0;dv<=112;dv++) {
            const row=v0+dv;
            if (row<1 || row>=SIDE-1) continue;
            const b=Math.min(6,dv>>4), fv=(dv-(b<<4))/16, j=row-cz;
            for (let du=0;du<=112;du++) {
                const col=u0+du;
                if (col<1 || col>=SIDE-1) continue;
                const a=Math.min(6,du>>4), fu=(du-(a<<4))/16, k=a+b*8, i=col-cx;
                const rowD=(n:number)=>rd[n]!+fu*(rd[n+1]!-rd[n]!);
                const dist=rowD(k)*(1-fv)+rowD(k+8)*fv;
                const rowS=(n:number)=>rs[n]!+fu*(rs[n+1]!-rs[n]!);
                const mask=rowS(k)*(1-fv)+rowS(k+8)*fv;
                let w=dist<=0.025 || mask>=0.35 ? 255 : dist<0.075 ? Math.round(255*(0.075-dist)/0.05) : 0;
                if (mask>0.10 && mask<0.35) w=Math.max(w,Math.round(255*(mask-0.10)/0.25));
                if (w<255 && Math.abs(i)<=38 && Math.abs(j)<=38) {
                    const rowH=(n:number)=>rh[n]!+fu*(rh[n+1]!-rh[n]!);
                    const height=rowH(k)*(1-fv)+rowH(k+8)*fv;
                    const rise=height-base-(at.dx*i+at.dz*j)*gain/SCALE;
                    // Ignore ordinary sloping sand even when the contact
                    // normal came from the opposite side of a ripple.
                    const step=Math.max(Math.abs(rh[k+1]!-rh[k]!),Math.abs(rh[k+8]!-rh[k]!),
                        Math.abs(rh[k+9]!-rh[k+1]!),Math.abs(rh[k+9]!-rh[k+8]!));
                    if (rise>0.07 && step>=0.12) w=Math.max(w,Math.min(255,Math.round(255*(rise-0.07)/0.08)));
                }
                const id=col+row*SIDE;
                if (w>0) {
                    const wall=this.walls ??= new Uint8Array(SIDE*SIDE);
                    if (w>wall[id]!) wall[id]=w;
                }
                if (dist<0.75 && Math.abs(i)<=CHAMFER_R && Math.abs(j)<=CHAMFER_R) {
                    hasRock = true;
                    chamfer[(j+CHAMFER_R)*CHAMFER_W+(i+CHAMFER_R)] = Math.min(60000,Math.max(0,Math.round(dist*10000)));
                }
            }
        }
        const wall = this.walls;
        if (wall) {
            for (let dj=-CHAMFER_R;dj<=CHAMFER_R;dj++) {
                const row=cz+dj;
                if (row<1 || row>=SIDE-1) continue;
                const cRow=(dj+CHAMFER_R)*CHAMFER_W, wRow=row*SIDE;
                for (let di=-CHAMFER_R;di<=CHAMFER_R;di++) {
                    const col=cx+di;
                    if (col<1 || col>=SIDE-1) continue;
                    const wv=wall[wRow+col]!;
                    if (wv>=128) {
                        const seed=Math.round(250*(255-wv)/127);
                        if (seed<chamfer[cRow+di+CHAMFER_R]!) chamfer[cRow+di+CHAMFER_R]=seed;
                        hasRock=true;
                    }
                }
            }
        }
        if (!hasRock) return;
        for (let y=0;y<CHAMFER_W;y++) {
            const rOff=y*CHAMFER_W;
            for (let x=0;x<CHAMFER_W;x++) {
                let d=chamfer[rOff+x]!;
                if (x>0) d=Math.min(d,chamfer[rOff+x-1]!+125);
                if (y>0) {
                    const pOff=rOff-CHAMFER_W;
                    d=Math.min(d,chamfer[pOff+x]!+125);
                    if (x>0) d=Math.min(d,chamfer[pOff+x-1]!+177);
                    if (x+1<CHAMFER_W) d=Math.min(d,chamfer[pOff+x+1]!+177);
                }
                chamfer[rOff+x]=d;
            }
        }
        for (let y=CHAMFER_W-1;y>=0;y--) {
            const rOff=y*CHAMFER_W;
            for (let x=CHAMFER_W-1;x>=0;x--) {
                let d=chamfer[rOff+x]!;
                if (x+1<CHAMFER_W) d=Math.min(d,chamfer[rOff+x+1]!+125);
                if (y+1<CHAMFER_W) {
                    const nOff=rOff+CHAMFER_W;
                    d=Math.min(d,chamfer[nOff+x]!+125);
                    if (x+1<CHAMFER_W) d=Math.min(d,chamfer[nOff+x+1]!+177);
                    if (x>0) d=Math.min(d,chamfer[nOff+x-1]!+177);
                }
                chamfer[rOff+x]=d;
            }
        }
        const rc = this.rockCap ??= new Uint8Array(SIDE*SIDE);
        const h = this.bed;
        const span = 112;
        for (let dj=-span;dj<=span;dj++) {
            const row=cz+dj;
            if (row<1 || row>=SIDE-1) continue;
            const cRow=(dj+CHAMFER_R)*CHAMFER_W, wRow=row*SIDE;
            for (let di=-span;di<=span;di++) {
                const col=cx+di;
                if (col<1 || col>=SIDE-1) continue;
                const dm=chamfer[cRow+di+CHAMFER_R]!*0.0001;
                if (dm>=0.825) continue;
                const cap=dm<=0.025 ? 255 : Math.max(0,Math.min(255,Math.round(255*(1-Math.min(1,0.60*(dm-0.025)/LIMIT)))));
                const id=wRow+col;
                if (cap>rc[id]!) {
                    rc[id]=cap;
                    if (h && h[id]!==0) {
                        const free=1-(this.walls?.[id] ?? 0)/255;
                        const capH=Math.min(LIMIT*free,LIMIT*(1-cap/255));
                        const clamped=Math.max(-capH,Math.min(capH,h[id]!));
                        if (clamped!==h[id]!) {
                            this.litres=Math.max(0,this.litres+(h[id]!-clamped)*LITRES);
                            h[id]=clamped;
                        }
                    }
                }
            }
        }
    }
    /** Frees the sand bed underneath a boulder once it is broken into loose rubble. */
    unprotect(x: number, z: number, radius: number) {
        const wall=this.walls, rc=this.rockCap;
        if (!wall && !rc) return;
        const cx=Math.round((x-LEFT)*SCALE), cz=Math.round((z-BACK)*SCALE);
        const r=Math.ceil(radius*SCALE), r2=(radius*SCALE)**2;
        const i0=Math.max(0,cx-r), i1=Math.min(SIDE-1,cx+r);
        const j0=Math.max(0,cz-r), j1=Math.min(SIDE-1,cz+r);
        for (let j=j0;j<=j1;j++) {
            const dz=j-cz, row=j*SIDE;
            for (let i=i0;i<=i1;i++) {
                const dx=i-cx;
                if (dx*dx+dz*dz<=r2) {
                    if (wall) wall[row+i]=0;
                    if (rc) rc[row+i]=0;
                }
            }
        }
    }
    /** Follows the square of the map: see tread.ts. */
    carry(columns: number, rows: number) {
        const go = <T extends Float32Array | Uint8Array>(from: T | undefined): T | undefined => {
            if (!from) return from;
            const wide = SIDE-Math.abs(columns);
            // Row by row, away from where it is read next. What comes in is untouched ground.
            for (let n=0;n<SIDE;n++) {
                const j = rows>=0 ? n : SIDE-1-n, old = j+rows;
                const at = j*SIDE;
                if (wide<=0 || old<0 || old>=SIDE) { from.fill(0,at,at+SIDE); continue; }
                const first = old*SIDE+Math.max(0,columns), to = at+Math.max(0,-columns);
                from.copyWithin(to,first,first+wide);
                from.fill(0,at,to);
                from.fill(0,to+wide,at+SIDE);
            }
            return from;
        };
        this.bed = go(this.bed);
        this.walls = go(this.walls);
        this.rockCap = go(this.rockCap);
        for (const q of this.loose) { q.cx-=columns; q.cz-=rows; }
        this.loose = this.loose.filter(q => Math.min(q.cx,q.cz,SIDE-1-q.cx,SIDE-1-q.cz)>=REACH+2);
    }
    /** Takes the layer off, and puts another on or a clean one. */
    swap(other?: Layer): Layer {
        const old = { bed:this.bed, walls:this.walls, rockCap:this.rockCap, shaped:this.shaped, loose:this.loose };
        this.bed = other?.bed;
        this.walls = other?.walls;
        this.rockCap = other?.rockCap;
        this.shaped = other?.shaped ?? false;
        this.loose = other?.loose ?? [];
        return old;
    }
    private stamp?: Float16Array<ArrayBuffer>;
    height(x: number,z: number) {
        const i = Math.round((x-LEFT)*SCALE), j = Math.round((z-BACK)*SCALE);
        return this.bed?.[i+j*SIDE] ?? 0;
    }

    apply(kind: Stroke, at: Contact, angle: number, send: Upload) {
        const foot = kind==='left' || kind==='right';
        const r = foot ? 18 : REACH;
        const cx = Math.round((at.x-LEFT)*SCALE), cz = Math.round((at.z-BACK)*SCALE);
        if (Math.min(cx,cz,SIDE-1-cx,SIDE-1-cz) < r+2) return false;
        if (kind==='pour' && this.litres < 0.001) return false;
        if (foot && this.depth===0) return false;
        const h = this.bed ??= new Float32Array(SIDE*SIDE);
        const soil = at.soil ?? SOILS[0]!;
        const sink = this.depth*mix(soil.sink,at.wet), rise = mix(soil.rim,at.wet);
        if (kind==='dig') this.load = soil;
        if (kind==='pour') at = {...at,soil:this.load};
        const s = Math.sin(angle), c = Math.cos(angle);
        const radius = foot ? 14 : 30;
        const centre = cx+cz*SIDE;
        const weight = (i: number,j: number) => {
            const x = i/SCALE, z = j/SCALE;
            if (foot) return sole((kind==='left' ? -1 : 1)*(c*x-s*z),s*x+c*z);
            return 1-(i*i+j*j)/(radius*radius);
        };
        // Count capacity first, so an almost empty shovel still makes a
        // smooth deposit. A full stroke lifts up to about twelve litres.
        const sign = kind==='pour' ? 1 : -1;
        let total = 0, rim = 0;
        const width = 2*r+1;
        const data = this.stamp ??= new Float16Array((2*REACH+1)**2*4);
        const rc = this.rockCap;
        for (let j=-radius;j<=radius;j++) for (let i=-radius;i<=radius;i++) {
            const k = centre+i+j*SIDE;
            const w = weight(i,j);
            const firm = foot ? Math.min(1,Math.max(0,1+h[k]!/soil.pack)) : 1;
            const press = foot ? firm*sink*Math.min(1,soil.crisp*Math.sqrt(Math.max(0,w))) : 0.075*Math.max(0,w)**2;
            const free = 1-(this.walls?.[k] ?? 0)/255;
            const maxDepth = !foot && rc ? Math.min(LIMIT*free,LIMIT*(1-rc[k]!/255)) : LIMIT*free;
            const d = Math.max(0,Math.min(maxDepth-sign*h[k]!,press*free));
            const a = 4*((j+r)*width+i+r);
            data[a] = d;
            data[a+1] = foot && w<0 && w>-1.1 ? -free*w*(1.1+w) : 0;
            total += data[a]!;
            rim += data[a+1]!;
        }
        if (total<=0) return false;
        const amount = kind==='pour' ? Math.min(1,this.litres/(total*LITRES)) : 1;
        if (foot) this.prints++;
        else {
            this.litres = Math.max(0,this.litres-sign*amount*total*LITRES);
            this.shaped = true;
        }
        for (let j=-radius;j<=radius;j++) for (let i=-radius;i<=radius;i++) {
            const k = centre+i+j*SIDE, a = 4*((j+r)*width+i+r);
            const ridge = foot ? data[a+1]!*total*rise/Math.max(1,rim) : 0;
            const free = 1-(this.walls?.[k] ?? 0)/255;
            const capH = !foot && rc ? Math.min(LIMIT*free,LIMIT*(1-rc[k]!/255)) : LIMIT;
            h[k] = Math.max(-capH,Math.min(capH,h[k]! + sign*amount*data[a]! + ridge));
        }
        this.settle(cx,cz,at,r,foot ? 2 : 6);
        this.publish(cx,cz,r,send,!foot);
        if (!foot) {
            // A continuous dig renews its neighbourhood. Work through
            // disjoint strokes in turn so the cost per tick is bounded.
            this.loose = this.loose.filter(q => Math.hypot(q.cx-cx,q.cz-cz)>radius);
            this.loose.push({cx,cz,at,left:48});
        }
        return true;
    }

    tick(send: Upload) {
        const patch = this.loose.shift();
        if (!patch) return;
        const { cx,cz,at } = patch;
        const moved = this.settle(cx,cz,at,REACH,4);
        if (moved>0) this.publish(cx,cz,REACH,send,moved>0.0002);
        if (moved>0.00004 && --patch.left>0) this.loose.push(patch);
    }

    // Move a thin layer of sand down local gradients when wash reaches
    // a footprint. Exchange equal volumes. Never smooth the whole bank.
    rinse(x: number, z: number, strength: number, send: Upload) {
        const h=this.bed;
        if (!h || this.wash<=0) return;
        const cx=Math.round((x-LEFT)*SCALE), cz=Math.round((z-BACK)*SCALE);
        if (Math.min(cx,cz,SIDE-1-cx,SIDE-1-cz)<20) return;
        const centre=cx+cz*SIDE;
        const rate=Math.min(0.26,0.18*strength*this.wash);
        for (let n=0;n<4;n++) {
            const step = n%2 ? -1 : 1;
            for (let j=-16;j<16;j++) for (let i=-16;i<16;i++) {
                const k=centre+step*(i+j*SIDE);
                const right=rate*(h[k+step]!-h[k]!), ahead=rate*(h[k+step*SIDE]!-h[k]!);
                h[k]!+=right+ahead;
                h[k+step]!-=right;
                h[k+step*SIDE]!-=ahead;
            }
        }
        this.publish(cx,cz,18,send);
    }

    private settle(cx: number, cz: number, at: Contact, r: number, iterations: number) {
        const h = this.bed!, centre = cx+cz*SIDE, rc = this.rockCap;
        let most = 0;
        // Transfer excess to the lower neighbour. Each pair conserves
        // volume. Include the local bed slope. Damp sand holds a steeper lip.
        const soil = at.soil ?? SOILS[0]!;
        const slope = (this.repose-SOILS[0]!.repose[0]+mix(soil.repose,at.wet))/SCALE;
        // Limit the tilt from a single sample on a ripple or pebble. A
        // slope alone must never start an avalanche on an undisturbed bed.
        const gain = 1/(SCALE*Math.max(1,Math.hypot(at.dx,at.dz)/0.32));
        const dx=at.dx*gain, dz=at.dz*gain;
        const move = (a: number,b: number,base: number,limit: number) => {
            const diff = h[a]!-h[b]!-base;
            if (Math.abs(diff)<=limit) return;
            const free = this.walls ? 1-Math.max(this.walls[a]!,this.walls[b]!)/255 : 1;
            let flow = 0.36*(diff-Math.sign(diff)*limit)*free;
            if (rc) {
                const capA = LIMIT*(1-rc[a]!/255), capB = LIMIT*(1-rc[b]!/255);
                if (flow>0) flow = Math.min(flow,Math.max(0,h[a]!+capA),Math.max(0,capB-h[b]!));
                else flow = -Math.min(-flow,Math.max(0,capA-h[a]!),Math.max(0,h[b]!+capB));
            }
            if (flow===0) return;
            most = Math.max(most, Math.abs(flow));
            h[a]! -= flow;
            h[b]! += flow;
        };
        for (let n=0;n<iterations;n++) {
            const step = (n&1) ? -1 : 1;
            const span = r-2;
            for (let j=-span;j<span;j++) for (let i=-span;i<span;i++) {
                const k = centre+step*(i+j*SIDE);
                move(k,k+step,step*dx,slope);
                move(k,k+step*SIDE,step*dz,slope);
                move(k,k+step*(SIDE+1),step*(dx+dz),Math.SQRT2*slope);
                move(k+step,k+step*SIDE,step*(dz-dx),Math.SQRT2*slope);
            }
        }
        return most;
    }

    private publish(cx: number, cz: number, r: number, send: Upload, strike = false) {
        const data=this.stamp!, h=this.bed!, centre=cx+cz*SIDE, width=2*r+1;
        for (let j=-r;j<=r;j++) for (let i=-r;i<=r;i++) {
            const k = centre+i+j*SIDE, a = 4*((j+r)*width+i+r);
            data[a] = h[k]!;
            data[a+1] = 0.5*SCALE*(h[k+1]!-h[k-1]!);
            data[a+2] = 0.5*SCALE*(h[k+SIDE]!-h[k-SIDE]!);
            data[a+3] = Math.min(1,Math.abs(h[k]!)*32);
        }
        send(cx-r,cz-r,width,data,strike);
    }
}
