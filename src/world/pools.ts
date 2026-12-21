/** WHY: measure water actually retained in edited hollows, separately
 * from the GPU flow solver. The outside route sets the spill level. */
import { BACK, LEFT, SCALE, POOL_SIDE as WIDTH } from './sand.ts';

const GRID=SCALE/4;
const steps = [-1,1,-WIDTH,WIDTH];
type Basin = { cells:number[]; spill:number };

// Open cells in order of height. The first connected route from the
// outside to a lower cell gives its spill height, even round a corner.
export function drainage(bed:Map<number,number>) {
    const open = new Set<number>();
    const basins:Basin[] = [];
    for (const rim of [...bed.keys()].sort((a,b)=>bed.get(a)!-bed.get(b)!)) {
        if (open.has(rim) || steps.every(d=>bed.has(rim+d) && !open.has(rim+d))) continue;
        const spill=bed.get(rim)!;
        const cells=[rim];
        open.add(rim);
        let low=spill;
        for (const i of cells) for (const d of steps) {
            const j=i+d, h=bed.get(j);
            if (h===undefined || h>spill || open.has(j)) continue;
            open.add(j);
            low=Math.min(low,h);
            cells.push(j);
        }
        // A ripple or a single noisy sample cannot hold a visible pool.
        if (cells.length>=6 && spill-low>0.018) {
            basins.push({cells,spill});
        }
    }
    return basins;
}

// Only an explicit measurement reads the GPU. Integrate the actual
// water in surveyed cells, up to each hollow's lowest spill height.
export class Pools {
    litres=0;
    private cells = new Set<number>();

    survey(x:number,z:number) {
        const cx=Math.round((x-LEFT)*GRID), cz=Math.round((z-BACK)*GRID);
        for (let j=-17;j<=17;j++) for (let i=-17;i<=17;i++) {
            this.cells.add(cx+i+WIDTH*(cz+j));
        }
    }

    async measure(device:GPUDevice,water:GPUTexture) {
        if (!this.cells.size) return 0;
        const stride=WIDTH*8;
        const copy=device.createBuffer({size:stride*WIDTH,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
        const e=device.createCommandEncoder();
        e.copyTextureToBuffer({texture:water},{buffer:copy,bytesPerRow:stride},[WIDTH,WIDTH]);
        device.queue.submit([e.finish()]);
        try {
            await copy.mapAsync(GPUMapMode.READ);
            const values=new Float16Array(copy.getMappedRange());
            const bed=new Map<number,number>();
            for (const i of this.cells) bed.set(i,values[4*i]-values[4*i+1]);
            let volume=0;
            for (const b of drainage(bed)) for (const i of b.cells) {
                volume+=Math.max(0,Math.min(b.spill,values[4*i])-bed.get(i)!);
            }
            return this.litres=volume*1000/(GRID*GRID);
        } finally { copy.destroy(); }
    }
}
