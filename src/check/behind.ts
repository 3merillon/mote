/**
 * WHY: on a page the card answers some pictures late, and a check that waits for it after each picture would never see what that does to a flight. So here answers lie for some pictures before the
 * walker hears them. Counted in pictures: these checks once counted answers, and since an eye at rest is answered only now and then, five of them were most of a second, and a flight began in rock
 * that nobody had heard of yet.
 */
import type { Camera } from '../camera.ts';
import type { Renderer } from '../gpu/frame.ts';
import { Walker } from '../world/walker.ts';

export class Behind extends Walker {
    private readonly pictures: number;
    private picture = 0;
    private readonly post: { due: number; answer: Parameters<Walker['hear']> }[] = [];

    constructor(pictures = 5) { super(); this.pictures = pictures; }

    override hear(...answer: Parameters<Walker['hear']>): void { this.post.push({ due: this.picture + this.pictures, answer }); }

    override step(camera: Camera, renderer: Renderer, seconds: number): void {
        super.step(camera, renderer, seconds);
        this.picture++;
        while (this.post.length > 0 && this.post[0]!.due <= this.picture) super.hear(...this.post.shift()!.answer);
    }

    override forget(): void {
        super.forget();
        this.post.length = 0;
    }
}
