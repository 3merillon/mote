/**
 * WHY: the marbles as a scene of the page (`?scene=marbles`): exact spheres, with which the splats were first proven, and still the quickest way to look at them alone.
 */
import type { Camera } from './camera.ts';
import type { Gpu } from './gpu/device.ts';
import type { Renderer } from './gpu/frame.ts';
import { buildMarbles, marbleField, type Marbles } from './scene/marbles.ts';
import { flightSection } from './sections.ts';
import type { Stage } from './stage.ts';
import { count, millions } from './panel.ts';
import { keepFlight, number } from './visit.ts';

export async function marbles(gpu: Gpu, renderer: Renderer, camera: Camera, list: () => void): Promise<Stage> {
    let scene: Marbles | null = null;
    const home = (): void => {
        const away = scene!.extent;
        camera.look([away * 0.18, away * 0.34, -away * 1.06], [0, 0.6, away * 0.04]);
    };
    const build = async (wanted: number): Promise<string> => {
        const next = await buildMarbles(gpu, marbleField(wanted * 1e6));
        await renderer.setScene(next);
        scene?.destroy();
        scene = next;
        home();
        return `${(next.splatCount / 1e6).toFixed(1)} million splats in ${next.spheres.length} marbles`;
    };
    await build(number('splats', 10.5));
    return {
        sections: [flightSection(camera, { home, list, keep: () => keepFlight(camera) })], levers: { splats: build }, step: () => undefined, settled: () => 1,
        rows: (panel) => {
            panel.row('Splats in scene', millions(scene!.splatCount), true);
            panel.row('Splats drawn', millions(renderer.drawn.splats));
            panel.row('Pages drawn', `${count(renderer.drawn.pages)} of ${count(scene!.pageCount)}`);
        },
    };
}
